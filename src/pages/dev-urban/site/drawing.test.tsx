import type { ReactNode } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DrawRequest, DrawTool, LngLat } from '../types'
import { useDrawing } from './drawing'
import { MapTooltipCard } from '@/components/ui/map-tooltip-card'

// Keep the real map click handling, draft transitions and toolbar. Only the map renderer is replaced.
const surface = vi.hoisted(() => {
  const events = new EventTarget()
  const canvas = Object.assign(new EventTarget(), {
    style: { cursor: '' },
    ownerDocument: { activeElement: null },
    focus: vi.fn(),
  })
  const map = {
    getCanvas: () => canvas,
    getContainer: () => ({}),
    getCenter: () => ({ lng: -122, lat: 54 }),
    project: ([lng, lat]: number[]) => ({ x: lng * 100000, y: lat * 100000 }),
    on: events.addEventListener.bind(events),
    off: events.removeEventListener.bind(events),
    doubleClickZoom: { isEnabled: () => true, disable: vi.fn(), enable: vi.fn() },
  }
  return { map, events, canvas }
})
vi.mock('react-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-dom')>()),
  createPortal: (children: ReactNode) => children,
}))
vi.mock('@/components/ui/map', () => ({
  useMap: () => ({ map: surface.map, isLoaded: true }),
  MapMarker: ({ children }: { children: ReactNode }) => children,
  MarkerContent: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/components/ui/map-layers', () => ({
  MapFillLayer: () => null,
  MapLineLayer: () => null,
}))

function Harness({ request }: { request: DrawRequest }) {
  const { start, layers, controls } = useDrawing()
  return (
    <>
      <button onClick={() => start(request)}>Begin</button>
      {layers}
      {controls}
    </>
  )
}

let app: ReactTestRenderer
function begin(tool: DrawTool, onFinish = vi.fn<(points: LngLat[]) => void>()) {
  act(() => {
    app = create(<Harness request={{ tool, onFinish }} />)
  })
  act(() => {
    app.root.findByType('button').props.onClick()
  })
  return onFinish
}
const drawing = () => app.root.findAllByProps({ 'aria-label': 'Drawing controls' }).length > 0
const tap = ([lng, lat]: LngLat) =>
  act(() => {
    surface.events.dispatchEvent(
      Object.assign(new Event('click'), {
        lngLat: { lng, lat },
        point: surface.map.project([lng, lat]),
        originalEvent: new Event('click'),
      }),
    )
  })
const key = (key: string, shiftKey = false) =>
  act(() => {
    surface.canvas.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key, shiftKey }))
  })
const button = (name: string) =>
  app.root.findAllByType('button').find((item) => item.props['aria-label'] === name || item.children.includes(name))!

afterEach(() => {
  act(() => {
    app.unmount()
  })
  vi.clearAllMocks()
})

describe('shared urban drawing workflow', () => {
  it.each(['rectangle', 'circle', 'corridor', 'sightline', 'profile'] as const)(
    'completes %s with two distinct points',
    (tool) => {
      const finish = begin(tool)
      key('Enter')
      key('Enter')
      expect(finish).not.toHaveBeenCalled()
      expect(app.root.findByProps({ role: 'alert' }).children).toContain('Choose a different point.')
      tap([-121.999, 54.001])
      expect(finish).toHaveBeenCalledExactlyOnceWith([
        [-122, 54],
        [-121.999, 54.001],
      ])
      expect(drawing()).toBe(false)
      expect(surface.canvas.style.cursor).toBe('')
      expect(surface.map.doubleClickZoom.enable).toHaveBeenCalled()
    },
  )

  it('shows live rectangle dimensions at the pointer without committing a second point', () => {
    const finish = begin('rectangle')
    tap([-122, 54])
    act(() => {
      surface.events.dispatchEvent(Object.assign(new Event('mousemove'), { lngLat: { lng: -121.999, lat: 54.001 } }))
    })
    expect(app.root.findByType(MapTooltipCard).props.children).toBe('65.4 m × 111.2 m')
    expect(finish).not.toHaveBeenCalled()
  })

  it('retains the first anchor after a rejected second point', () => {
    const finish = begin('profile')
    finish.mockImplementationOnce(() => {
      throw new Error('Choose a point on the grid.')
    })
    tap([-122, 54])
    tap([-121, 54.2])
    expect(app.root.findByProps({ role: 'alert' }).children).toContain('Choose a point on the grid.')
    tap([-121.99, 54.01])
    expect(finish).toHaveBeenLastCalledWith([
      [-122, 54],
      [-121.99, 54.01],
    ])
    expect(drawing()).toBe(false)
  })

  it('lets a user undo, finish a building, correct validation and close near the first corner', () => {
    const finish = begin('building')
    finish.mockImplementationOnce(() => {
      throw new Error('The building overlaps another.')
    })
    tap([-122, 54])
    tap([-121.99, 54])
    expect(button('Finish').props.disabled).toBe(true)
    tap([-121.99, 54.01])
    act(() => {
      button('Finish').props.onClick()
    })
    expect(app.root.findByProps({ role: 'alert' }).children).toContain('The building overlaps another.')
    act(() => {
      button('Undo last point').props.onClick()
    })
    expect(button('Finish').props.disabled).toBe(true)
    tap([-122, 54.01])
    tap([-122.00001, 54])
    expect(finish).toHaveBeenLastCalledWith([
      [-122, 54],
      [-121.99, 54],
      [-122, 54.01],
    ])
    expect(drawing()).toBe(false)
  })

  it('lets the shared keyboard controls add one centre vertex and finish without another click', () => {
    const finish = begin('site')
    key(' ')
    expect(app.root.findAllByProps({ 'data-testid': 'map-sketch-vertex' })).toHaveLength(1)
    tap([-121.99, 54])
    key('Enter', true)
    expect(finish).not.toHaveBeenCalled()
    tap([-121.99, 54.01])
    key('Enter', true)
    expect(finish).toHaveBeenCalledExactlyOnceWith([
      [-122, 54],
      [-121.99, 54],
      [-121.99, 54.01],
    ])
    expect(drawing()).toBe(false)
  })

  it('places a single point from the toolbar', () => {
    const finish = begin('place')
    act(() => {
      button('Add map centre').props.onClick()
    })
    expect(finish).toHaveBeenCalledExactlyOnceWith([[-122, 54]])
    expect(drawing()).toBe(false)
  })

  it('returns focus to the canvas when toolbar undo disables itself, so Escape can cancel', () => {
    const finish = begin('site')
    key('Enter')
    surface.canvas.focus.mockClear()
    act(() => {
      button('Undo last point').props.onClick()
    })
    expect(button('Undo last point').props.disabled).toBe(true)
    expect(surface.canvas.focus).toHaveBeenCalledWith({ preventScroll: true })
    key('Escape')
    expect(drawing()).toBe(false)
    expect(finish).not.toHaveBeenCalled()
  })

  it('cancels without committing and releases all tap and keyboard listeners', () => {
    const finish = begin('site')
    tap([-122, 54])
    key('Backspace')
    expect(button('Undo last point').props.disabled).toBe(true)
    key('Escape')
    expect(drawing()).toBe(false)
    tap([-121, 54])
    key('Enter')
    expect(drawing()).toBe(false)
    expect(finish).not.toHaveBeenCalled()
  })
})
