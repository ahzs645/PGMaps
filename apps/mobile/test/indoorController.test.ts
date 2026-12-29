/** Exercise Field's real React controller and the pinned route engine. Only platform feedback and text entry are stubbed. */
import { visitorMap as map, visitorRouting as routing } from '@/pages/dev-indoor-maps/visitorRouting.testing'
import { createElement, createRef, useImperativeHandle } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import '@/lib/testing/reactAct.setup'
import { room, view } from '@/pages/dev-indoor-maps/visitorNetwork.testing'
import { describeWalk } from '@/pages/dev-indoor-maps/visitorTrip'
import { ARRIVE_AFTER } from '@/pages/dev-indoor-maps/stepCamera'
import { routeChanged } from '@/pages/dev-indoor-maps/instructionLink'
import { liveQuery } from '@/pages/dev-indoor-maps/live/preview'
import { checkWalk, itinerary, located, solve } from '../src/indoor/campus'
import type { RouteInput, SceneEvent } from '../src/indoor/model'
import { useCampus, type CampusController } from '../src/indoor/useCampus'

vi.mock('../src/components/haptics', () => ({ haptic: { done: vi.fn(), refused: vi.fn(), select: vi.fn() } }))
vi.mock('../src/components/native/Sheet', () => ({ useSheetSearch: () => ({ set: vi.fn() }) }))

const input: RouteInput = {
  from: located(room('10-2014')),
  to: located(room('10-3012')),
  profile: 'walk',
  outside: false,
  lift: false,
}
const handle = createRef<CampusController>()
const current = () => handle.current!
let tree: ReactTestRenderer
function Controller() {
  const api = useCampus(undefined, false)
  useImperativeHandle(handle, () => api, [api])
  return null
}
beforeEach(() => {
  act(() => {
    tree = create(createElement(Controller))
  })
})
afterEach(() => {
  act(() => tree.unmount())
  vi.useRealTimers()
})
const reply = (event: SceneEvent) => act(() => current().report(event))

async function complete() {
  const { id, action } = current().command!
  if (action.type !== 'route') throw Error('Expected Field to ask for a new route.')
  const trip = await solve(map, view, action.input, new AbortController().signal, routing)
  await reply({ type: 'route', id, trip: itinerary(trip, action.input) })
}

async function preview() {
  const { id, action } = current().command!
  if (action.type !== 'check') throw Error('Expected a separate visitor check.')
  const updated = checkWalk(map, action.input, action.change)
  const trip = await solve(map, view, updated.input, new AbortController().signal, routing)
  return { type: 'checked', id, preview: { ...updated, ...describeWalk(trip, action.slower) } } as const
}

it('allows a manual landing choice before and after the timed arrival, preserving the step', async () => {
  act(() => current().route(input))
  await complete()
  vi.useFakeTimers()
  act(() => current().show(2))
  expect(current().trip?.guide[2].lift).toBe('Lift 10 West')
  expect(current().level).toBe('2')
  act(() => current().previewFloor('2'))
  act(() => {
    vi.advanceTimersByTime(ARRIVE_AFTER + 1)
  })
  expect(current().level).toBe('2')
  act(() => current().show(2))
  act(() => {
    vi.advanceTimersByTime(ARRIVE_AFTER + 1)
  })
  expect(current().level).toBe('3')
  expect(current().arrived).toBe(true)
  // Tapping the map switch must not jump to the first instruction on that floor.
  act(() => current().showFloor('2'))
  expect(current().level).toBe('2')
  expect(current().index).toBe(2)
  // The floor menu also supplies the first matching step. The active transfer takes priority.
  act(() => current().showFloor('3', 3))
  expect(current().level).toBe('3')
  expect(current().index).toBe(2)
  act(() => current().previewFloor('2'))
  expect(current().level).toBe('2')
  expect(current().arrived).toBe(false)
  act(() => current().setSlower(true))
  act(() => {
    vi.advanceTimersByTime(ARRIVE_AFTER + 1)
  })
  expect(current().level).toBe('2')
  expect(current().index).toBe(2)
})

it('ignores an old sign reply, confirms a new starting point and plans the return from scratch', async () => {
  const start = { ...input, from: located(map.network.anchor('P01')), to: located(room('07-240')) }
  act(() => current().route(start))
  await complete()
  act(() => current().show(0))
  act(() => current().open('sign'))
  act(() => current().check('06-201'))
  const old = await preview()
  act(() => current().editSign('04-313'))
  await reply(old)
  expect(current().preview).toBeUndefined()
  expect(current().index).toBe(0)
  expect(current().from).toEqual(start.from)
  act(() => current().check('06-201'))
  await reply(await preview())
  expect(current().preview?.summary).toBe('15.0 m · 55 s · 4 steps')
  expect(current().from).toEqual(start.from)
  act(() => current().confirmCheck())
  await complete()
  const sign = located(room('06-201'))
  expect(current().from).toEqual(sign)
  expect(current().to).toEqual(start.to)
  act(() => current().returnTrip())
  await complete()
  expect(current().from).toEqual(start.to)
  expect(current().to).toEqual(sign)
})

it('takes the packaged map back to the overview even while a check is running', async () => {
  act(() => current().route(input))
  await complete()
  act(() => current().show(2))
  act(() => current().check({ lift: 'Lift 10 West' }))
  expect(current().checking).toBe(true)
  act(() => current().show())
  expect(current().checking).toBe(false)
  expect(current().index).toBeUndefined()
  expect(current().command?.action).toEqual({ type: 'show' })
})

it('keeps the current step when a lift check fails and accepts only a successful retry', async () => {
  act(() => current().route(input))
  await complete()
  act(() => current().show(2))
  act(() => current().open('report'))
  const change = { lift: 'Lift 10 West' }
  act(() => current().check(change))
  const id = current().command!.id
  await reply({ type: 'checked', id, error: 'Cannot check indoor closures for this walk.' })
  act(() => current().confirmCheck())
  expect(current().trip?.distance).toBe('46.6 m')
  expect(current().index).toBe(2)
  expect(current().preview).toBeUndefined()
  expect(current().restrictions).toBeUndefined()
  expect(current().checking).toBe(false)
  expect(current().error).toContain('Cannot check')
  act(() => current().check(change))
  await reply(await preview())
  expect(current().error).toBe('')
  expect(current().preview?.summary).toContain('127.5 m')
  expect(current().trip?.distance).toBe('46.6 m')
  act(() => current().confirmCheck())
  await complete()
  expect(current().trip?.distance).toBe('127.5 m')
})

it('checks a detour before accepting it, preserves it on the way back and clears it on end', async () => {
  act(() => current().route(input))
  await complete()
  act(() => current().setSlower(true))
  act(() => current().check({ lift: 'Lift 10 West' }))
  await reply(await preview())
  expect(current().trip?.distance).toBe('46.6 m')
  expect(current().preview?.warnings.join(' ')).toContain('80.9 m')
  act(() => current().confirmCheck())
  await complete()
  expect(current().trip?.distance).toBe('127.5 m')
  expect(current().restrictions).toContain('Lift 10 West')
  act(() => current().returnTrip())
  await complete()
  expect(current().trip?.guide.some((step) => step.lift === 'Lift 10 West')).toBe(false)
  act(() => current().end())
  expect(current().restrictions).toBeUndefined()
  expect(current().slower).toBe(false)
  expect(current().trip).toBeUndefined()
})

it('keeps stale step links on the overview and ignores an earlier route response', async () => {
  act(() => current().route(input))
  const { id } = current().command!
  await reply({ type: 'opened', from: input.from, route: input, index: 2, stepRef: 'outdated' })
  await reply({ type: 'route', id, error: 'Stale result' })
  expect(current().routing).toBe(true)
  await complete()
  expect(current().index).toBeUndefined()
  expect(current().trip?.notices).toContain(routeChanged)
})

it('keeps simulation state separate from a live journey and ignores late readings', async () => {
  expect(current().simulation.query).toBe(liveQuery(''))
  act(() => current().simulate('scenario=busy&mode=rooms&minute=795&from=07-240'))
  const first = current().simulation.query
  expect(first).not.toContain('from=')
  act(() => current().simulate('building=sport&look=stacked'))
  await reply({ type: 'simulation', query: first, data: null })
  expect(current().simulation.data).toBeUndefined()
  expect(current().simulation.query).toContain('building=sport')
  expect(current().from).toBeUndefined()
})
