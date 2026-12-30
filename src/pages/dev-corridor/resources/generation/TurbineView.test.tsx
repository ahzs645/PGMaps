import { useEffect } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import type { MapEffectFrame } from '@pgmaps/geo-toolkit/map/map-effects'
import { sitesFor, type Data } from '../model'
import { TurbineView } from './TurbineView'
import type { Turbine } from './turbine'
import { useTurbineSymbols } from './symbols'
import { corridorJson } from '@/pages/dev-corridor/testing/corridorFile'

const motion = vi.hoisted(() => ({ reduce: false }))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => motion.reduce }))
const map = vi.hoisted(() => ({
  getCanvas: () => ({ style: {} }),
  isMoving: () => false,
  on: vi.fn(),
  off: vi.fn(),
  getZoom: () => 5,
}))
vi.mock('@/components/ui/map', () => ({ useMap: () => ({ map, isLoaded: true }) }))
const energy = corridorJson('resources/energy.json')
const records: Turbine[] = energy.turbines
let view: ReactTestRenderer

afterEach(() => {
  act(() => view?.unmount())
  motion.reduce = false
  vi.unstubAllGlobals()
})

const spin = () => view.root.findAllByType('button').find((b) => b.props['aria-pressed'] != null)!
const click = (label: string) =>
  act(() => {
    view.root
      .findAllByType('button')
      .find((b) => b.props['aria-label'] === label)!
      .props.onClick()
  })
const polygonPoints = () => view.root.findAllByType('polygon').map((f) => f.props.points)
const display = (i: number) => <TurbineView turbine={records[i]} />
function open() {
  const frame = vi.fn().mockReturnValue(5)
  const cancel = vi.fn()
  vi.stubGlobal('requestAnimationFrame', frame)
  vi.stubGlobal('cancelAnimationFrame', cancel)
  vi.stubGlobal('document', new EventTarget())
  act(() => {
    view = create(display(0))
  })
  return { frame, cancel }
}

it('opens still, shows another angle on request and releases the animation on selection change', () => {
  const { frame, cancel } = open()
  const angle = polygonPoints()
  click('Orbit right')
  expect(polygonPoints()).not.toEqual(angle)
  click('Orbit left')
  expect(polygonPoints()).toEqual(angle)
  expect(frame).not.toHaveBeenCalled()
  act(() => spin().props.onClick())
  expect(spin().props['aria-pressed']).toBe(true)
  act(() => frame.mock.calls[0][0](1000))
  act(() => frame.mock.calls[1][0](1050))
  expect(polygonPoints()).not.toEqual(angle)
  act(() => view.update(display(1)))
  expect(cancel).toHaveBeenCalledWith(5)
  expect(spin().props['aria-pressed']).toBe(false)
})

it('continues to allow single steps when reduced motion disables playback', () => {
  motion.reduce = true
  const { frame } = open()
  expect(spin().props.disabled).toBe(true)
  const angle = polygonPoints()
  click('Step rotor 15 degrees')
  expect(polygonPoints()).not.toEqual(angle)
  expect(frame).not.toHaveBeenCalled()
})

it('stops immediately on a reduced-motion request and stays stopped when the preference changes back', () => {
  const { frame, cancel } = open()
  act(() => spin().props.onClick())
  motion.reduce = true
  act(() => view.update(display(0)))
  expect(cancel).toHaveBeenCalledWith(5)
  motion.reduce = false
  act(() => view.update(display(0)))
  expect(spin().props['aria-pressed']).toBe(false)
  expect(frame).toHaveBeenCalledTimes(1)
})

it('picks a rotor on its visible symbol and releases clicks for measurement tools', () => {
  const data: Data = { energy, mines: null, fires: null, harvest: null, solar: null }
  const rows = sitesFor(data, 'turbines', 2025, 0, 0)
  const choose = vi.fn()
  const shown: ReturnType<typeof useTurbineSymbols>[] = []
  function Layer({ active }: { active: boolean }) {
    const model = useTurbineSymbols(records, rows[0].id, rows, choose, active, false)
    useEffect(() => {
      shown.push(model)
    }, [model])
    return null
  }
  act(() => {
    view = create(<Layer active />)
  })
  const context = {
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    rotate: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
  }
  // Clusters draw one symbol at this scale. All original location dots remain.
  const model = shown[0]!
  model.effect({ context, project: () => [75, 70], width: 100, height: 100, map } as unknown as MapEffectFrame)
  expect(context.translate).toHaveBeenCalledTimes(1)
  expect(model.pinHeight()).toBeCloseTo(25 + (records[0].hub + records[0].rotor / 2) * 0.2)
  const click = map.on.mock.calls.find(([event]) => event === 'click')![1]
  const e = { point: { x: 75, y: 55 }, preventDefault: vi.fn(), originalEvent: { defaultPrevented: false } }
  click({ ...e, defaultPrevented: true })
  expect(choose).not.toHaveBeenCalled()
  click(e)
  expect(choose).toHaveBeenCalledWith(rows[0])
  act(() => view.update(<Layer active={false} />))
  expect(map.off).toHaveBeenCalledWith('click', click)
})
