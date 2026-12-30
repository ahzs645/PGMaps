import { afterEach, expect, it, vi } from 'vitest'
import { cityGrid } from './grid'
import { createPlan } from './plan'
import * as quake from './quake'
import { DEFAULT_SCENARIO, type CityFrame } from './scenario'
import * as streamlines from './streamlines'
import * as surface from './surface'
import { CITY_N, type CitySite } from './types'

const noop = () => {}
function fakeCanvas() {
  const context = {
    setTransform: noop,
    save: noop,
    restore: noop,
    fillRect: noop,
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    rect: noop,
    scale: noop,
    beginPath: noop,
    setLineDash: noop,
    clip: noop,
    stroke: noop,
    arc: vi.fn(),
    translate: vi.fn(),
    drawImage: vi.fn(),
    fill: vi.fn(),
  }
  const canvas = Object.assign(new EventTarget(), {
    style: { cursor: 'pointer', touchAction: 'auto' },
    getContext: () => context,
    setPointerCapture: noop,
    hasPointerCapture: () => true,
    releasePointerCapture: vi.fn(),
  })
  Object.assign(context, { canvas })
  return { canvas: canvas as unknown as HTMLCanvasElement, context }
}

function mount() {
  vi.stubGlobal('devicePixelRatio', 3)
  vi.stubGlobal('document', { createElement: () => fakeCanvas().canvas })
  vi.stubGlobal(
    'Path2D',
    class {
      moveTo = noop
      lineTo = noop
      closePath = noop
    },
  )
  const site: CitySite = {
    location: { name: 'Test', lng: 0, lat: 0 },
    terrain: { elevation: new Float32Array((CITY_N + 1) ** 2), resolution: 20, credit: '' },
    features: {
      buildings: [
        {
          rings: [
            [
              [-40, -40],
              [40, -40],
              [40, 40],
              [-40, 40],
            ],
          ],
          height: 42,
          estimated: false,
        },
      ],
      water: [],
      roads: [],
      parks: [],
      credit: '',
    },
  }
  const wind = { east: new Float32Array(CITY_N ** 2), north: new Float32Array(CITY_N ** 2) }
  const frame: CityFrame = {
    simulation: { mode: 'wind', wind, paths: [] },
    scenario: DEFAULT_SCENARIO,
    night: false,
    showField: true,
    time: 1,
    probe: null,
  }
  const { canvas, context } = fakeCanvas()
  const plan = createPlan(canvas, site, cityGrid(site))
  plan.resize(1000, 500)
  function send(type: string, offsetX: number, id = 1) {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      offsetX,
      offsetY: 250,
      button: 0,
      pointerId: id,
      deltaY: -200,
      deltaMode: 0,
    })
    canvas.dispatchEvent(event)
    return event
  }
  return { canvas, context, plan, frame, send }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('maps CSS offsets north-up at high DPI, clips margins and keeps the camera across resize', () => {
  const { canvas, plan } = mount()
  expect([canvas.width, canvas.height]).toEqual([2000, 1000])
  expect(plan.pick(260, 10)).toEqual([-500, 500])
  expect(plan.pick(740, 490)).toEqual([500, -500])
  expect(plan.pick(255, 10)).toBeNull()
  expect(plan.pick(NaN, 250)).toBeNull()
  plan.move('in')
  plan.move('up')
  plan.move('right')
  const focus = plan.pick(500, 250)!
  expect(focus[0]).toBeGreaterThan(0)
  expect(focus[1]).toBeGreaterThan(0)
  plan.resize(500, 1000)
  expect(plan.pick(250, 500)).toEqual(focus)
  plan.move('reset')
  expect(plan.pick(250, 500)).toEqual([0, 0])
  plan.dispose()
})

it('moves in finer steps with Shift and the arrow keys while keeping the same plan scale', () => {
  const { plan } = mount()
  plan.move('in')
  plan.move('right', true)
  const [east, north] = plan.pick(500, 250)!
  expect(east).toBeCloseTo(40 / 1.4)
  expect(north).toBe(0)
  plan.move('up')
  expect(plan.pick(500, 250)![1]).toBeCloseTo(180 / 1.4)
  plan.dispose()
})

it('anchors wheel, pan and pinch, releasing captures and listeners on disposal', () => {
  const { canvas, plan, send } = mount()
  const before = plan.pick(560, 250)!
  expect(send('wheel', 560).defaultPrevented).toBe(true)
  expect(plan.pick(560, 250)![0]).toBeCloseTo(before[0])
  send('pointerdown', 560)
  send('pointermove', 530)
  expect(plan.pick(530, 250)![0]).toBeCloseTo(before[0])
  send('pointerup', 530)
  plan.move('plan')
  send('pointerdown', 460)
  send('pointerdown', 540, 2)
  send('pointermove', 620, 2)
  expect(plan.pick(540, 250)![0]).toBeCloseTo(0)
  expect(plan.pick(620, 250)![0]).toBeCloseTo(40 / 0.48)
  plan.dispose()
  expect(send('wheel', 400).defaultPrevented).toBe(false)
  expect(canvas.releasePointerCapture).toHaveBeenCalledTimes(2)
  expect(canvas.style).toEqual({ cursor: 'pointer', touchAction: 'auto' })
  expect(plan.pick(500, 250)).toBeNull()
})

it('reuses static maps and invalidates values for a new simulation even with an identical surface key', () => {
  const { frame, plan, context } = mount()
  const base = vi.spyOn(surface, 'cityBase')
  const field = vi.spyOn(surface, 'fieldSurface')
  const wind = vi
    .spyOn(streamlines, 'drawStreamlines')
    .mockImplementation((_paths, _speed, _time, draw) => draw(0, 0, 8, 0, 1, 0.9))
  plan.render(frame)
  plan.render({ ...frame, time: 2 })
  expect(wind).toHaveBeenCalledTimes(2)
  expect(base).toHaveBeenCalledOnce()
  expect(field).toHaveBeenCalledOnce()
  plan.render({ ...frame, simulation: { ...frame.simulation } })
  expect(field).toHaveBeenCalledTimes(2)
  plan.render({ ...frame, night: true, showField: false })
  expect(base).toHaveBeenCalledTimes(2)
  context.drawImage.mockClear()
  plan.render({ ...frame, night: true, scenario: { ...frame.scenario, mode: 'rain' } })
  expect(context.drawImage).toHaveBeenCalledTimes(2)
  expect(field).toHaveBeenCalledTimes(2)
  expect(wind).toHaveBeenCalledTimes(4)
  plan.dispose()
})

it('places the probe in CSS pixels and reproduces the same rain impacts on seek', () => {
  const { frame, plan, context } = mount()
  function paint(time: number) {
    context.arc.mockClear()
    plan.render({
      ...frame,
      time,
      probe: [100, 100],
      showField: false,
      scenario: { ...frame.scenario, mode: 'rain', rain: 4 },
      simulation: { mode: 'rain', frames: [] },
    })
    return context.arc.mock.calls.slice()
  }
  const initial = paint(5)
  expect(initial[initial.length - 1].slice(0, 2)).toEqual([548, 202])
  expect(paint(6)).not.toEqual(initial)
  expect(paint(5)).toEqual(initial)
  plan.dispose()
})

it('applies one transverse movement per roof and keeps its footprint fixed for picking', () => {
  const { frame, plan, context } = mount()
  const sway = vi.spyOn(quake, 'citySway').mockReturnValue(2)
  plan.render({ ...frame, simulation: { mode: 'quake' }, scenario: { ...frame.scenario, mode: 'quake', bearing: 30 } })
  expect(sway).toHaveBeenCalledWith(0, 0, 42, 30, frame.scenario.strength, frame.time)
  expect(context.translate).toHaveBeenCalledWith(expect.closeTo(Math.sqrt(3)), expect.closeTo(-1))
  expect(context.fill).toHaveBeenCalledWith(expect.any(Path2D), 'evenodd')
  expect(plan.pick(500, 250)).toEqual([0, 0])
  plan.dispose()
})

it('propagates the visible S-wave crest northward according to the shared arrival model', () => {
  const { frame, plan, context } = mount()
  plan.render({
    ...frame,
    time: quake.cityArrival(0, 125, 0),
    simulation: { mode: 'quake' },
    scenario: { ...frame.scenario, mode: 'quake', bearing: 0 },
    showField: false,
  })
  expect(context.moveTo).toHaveBeenCalledWith(expect.closeTo(-Math.SQRT2 * surface.HALF), 125)
  expect(context.lineTo).toHaveBeenCalledWith(expect.closeTo(Math.SQRT2 * surface.HALF), 125)
  plan.dispose()
})
