import type { ReactNode } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import type { Earthquake } from './earthquakes'
import EarthquakeVolume from './EarthquakeVolume'
import { drawVolume } from './seismicCanvas'

// Run the real control and projection code without requiring a document or GPU.
vi.mock('@/components/ui/dialog-shell', () => ({ DialogShell: ({ children }: { children: ReactNode }) => children }))
vi.mock('./seismicCanvas', () => ({ drawVolume: vi.fn(() => []) }))

let view: ReactTestRenderer
afterEach(() => {
  act(() => view?.unmount())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

function mount() {
  const selected: Earthquake = {
    eventId: 'test',
    title: 'M5.8',
    geometry: { type: 'Point', coordinates: [148.73, -3.32] },
    magnitude: 5.8,
    depth: 10,
    from: 1,
    color: '#ff9c86',
    rows: [],
  }
  const neighbor = {
    ...selected,
    eventId: 'nearby',
    title: 'Nearby event',
    geometry: { ...selected.geometry, coordinates: [149, -3.4] },
    depth: 29,
  }
  vi.stubGlobal('window', { devicePixelRatio: 2 })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private callback: () => void) {}
      observe() {
        this.callback()
      }
      disconnect() {}
    },
  )
  const context = { setTransform: vi.fn() }
  const canvas = { clientWidth: 640, clientHeight: 420, getContext: () => context }
  const onRadius = vi.fn()
  act(() => {
    view = create(
      <EarthquakeVolume
        focus={selected}
        events={[selected, neighbor]}
        windowLabel="24 h through 2026-12-29 19:00 UTC"
        map={null}
        radius={250}
        onRadius={onRadius}
        onClose={vi.fn()}
      />,
      {
        createNodeMock: (el) => (el.type === 'canvas' ? canvas : null),
      },
    )
  })
  const button = (text: string) =>
    view.root.findAllByType('button').find((b) => b.children.some((c) => typeof c === 'string' && c.includes(text)))!
  const projection = () => vi.mocked(drawVolume).mock.lastCall!
  return { context, onRadius, button, projection, selected, neighbor }
}

it('redraws the filtered volume and drops a hovered event outside the new time range', () => {
  const { projection, selected, neighbor, onRadius } = mount()
  expect(JSON.stringify(view.toJSON())).toContain('24 h through 2026-12-29 19:00 UTC')
  vi.mocked(drawVolume).mockReturnValueOnce([{ event: neighbor, x: 20, y: 20, far: 1, size: 5, surfaceY: 5 }])
  const canvas = view.root.findByType('canvas').props
  act(() => canvas.onKeyDown({ key: 'ArrowLeft', stopPropagation: vi.fn(), preventDefault: vi.fn() }))
  act(() =>
    canvas.onPointerMove({
      isPrimary: true,
      clientX: 20,
      clientY: 20,
      currentTarget: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
    }),
  )
  expect(JSON.stringify(view.toJSON())).toContain('Nearby event')
  act(() =>
    view.update(
      <EarthquakeVolume
        focus={selected}
        events={[selected]}
        windowLabel="1 h through 2026-12-29 19:00 UTC"
        map={null}
        radius={250}
        onRadius={onRadius}
        onClose={vi.fn()}
      />,
    ),
  )
  expect(projection()[4].points).toHaveLength(1)
  expect(JSON.stringify(view.toJSON())).not.toContain('Nearby event')
  expect(JSON.stringify(view.toJSON())).toContain('1 h through 2026-12-29 19:00 UTC')
})

it('rotates the volume by drag and keyboard, resets the camera and changes physical depth scale', () => {
  const { projection, context, button } = mount()
  expect(context.setTransform).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0)
  expect(projection()[4].points).toHaveLength(2)
  const initial = projection()[3]
  const canvas = view.root.findByType('canvas').props
  act(() => {
    canvas.onPointerDown({ isPrimary: true, clientX: 12, clientY: 20, currentTarget: { setPointerCapture: vi.fn() } })
    canvas.onPointerMove({ isPrimary: true, clientX: 60, clientY: 45 })
    canvas.onLostPointerCapture()
  })
  const rotated = projection()[3]
  expect(rotated.surface).not.toEqual(initial.surface)
  act(() => canvas.onKeyDown({ key: 'ArrowRight', preventDefault: vi.fn(), stopPropagation: vi.fn() }))
  expect(projection()[3].surface).not.toEqual(rotated.surface)
  act(() => button('Reset view').props.onClick())
  expect(projection()[3].surface).toEqual(initial.surface)
  const scale = view.root.findAllByType(SegmentedControl).find((c) => c.props.label === 'Depth scale')!
  act(() => scale.props.onChange('true'))
  const actual = projection()[3]
  expect(actual.project(0, 0, 10).y - actual.project(0, 0, 0).y).toBeLessThan(
    initial.project(0, 0, 10).y - initial.project(0, 0, 0).y,
  )
})

it('plays the educational model only on request and stops it when scrubbing', () => {
  let frame!: FrameRequestCallback
  const request = vi.fn((next: FrameRequestCallback) => {
    frame = next
    return 11
  })
  const cancel = vi.fn()
  vi.stubGlobal('requestAnimationFrame', request)
  vi.stubGlobal('cancelAnimationFrame', cancel)
  vi.spyOn(performance, 'now').mockReturnValue(1000)
  const { button, projection, onRadius } = mount()
  expect(request).not.toHaveBeenCalled()
  const start = projection()[7]
  act(() => button('Play waves').props.onClick())
  act(() => frame(3000))
  expect(projection()[7]).toBeGreaterThan(start)
  act(() => view.root.findByType(NumericRangeField).props.onChange(0))
  expect(cancel).toHaveBeenCalledWith(11)
  expect(projection()[7]).toBe(0)
  const radius = view.root.findAllByType(SegmentedControl).find((c) => c.props.label === 'Volume radius')!
  act(() => radius.props.onChange('1000'))
  expect(onRadius).toHaveBeenCalledWith(1000)
})
