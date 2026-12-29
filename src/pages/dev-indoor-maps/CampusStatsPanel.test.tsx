import { useEffect } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import CampusStatsPanel from './CampusStatsPanel'
import { readStatsLink, type StatsLink } from './campusStatsLink'
import type { CampusStats, Nearest, StatPlace, StatTarget } from './campusStatsTypes'
import { useCampusStats, type StatsView } from './useCampusStats'

const place = (number: string, name: string, at: StatPlace['at'], storey: StatPlace['storey'] = '1'): StatPlace => ({
  key: 'rm-' + number,
  number,
  name,
  building: number.slice(0, 2),
  storey,
  at,
})
const office = place('08-101', 'Office', [0, 0])
const far = place('08-250', 'Office', [40, 0], '2')
const closed = place('08-199', 'Office', [90, 90])
const near = (number: string, name: string, metres: number): Nearest => ({
  place: place(number, name, [metres, 0]),
  metres,
  seconds: metres,
  floors: 0,
  lifts: 0,
  line: [{ storey: '1', points: [[0, 0, 0], [metres, 0, 0]] }], // prettier-ignore
})
const answers: Partial<Record<StatTarget, Nearest[]>> = {
  washroom: [near('08-103', 'Washroom', 11), near('08-104', 'Washroom', 22)],
  exit: [{ ...near('08-201', 'North entrance', 33), needsLift: true, unconfirmedLift: true }],
  stairs: [{ ...near('08-S1', 'Stairs', 5), place: { ...place('08-S1', 'Stairs', [5, 0]), inDirections: false } }],
  lift: [],
}
const nearest = vi.fn((from: { at: readonly number[] }, kind: StatTarget) =>
  from.at[0] < -80 ? undefined : from.at[0] > 80 ? [] : answers[kind],
)
const stats: CampusStats = {
  rooms: [office, far, closed],
  others: [place('08-150', 'Storage', [5, 5])],
  targets: () => [],
  nearest,
  closest: () => undefined,
  walk: () => undefined,
  field: () => [
    { room: office, metres: 11, seconds: 11, nearest: answers.washroom![0].place },
    { room: far, metres: 44, seconds: 44, nearest: answers.washroom![0].place },
    { room: closed },
  ],
  group: () => [],
  furthest: () => ({ ...near('08-250', 'Office', 200), from: office, to: far, floors: 5, lifts: 2 }),
}
let data: CampusStats | undefined = stats
vi.mock('@/lib/state/web/hooks', () => ({
  // The line is drawn as the network has it while the open floor is not there.
  useRead: (atom: unknown) => ({ data: atom === 'step-map' ? undefined : data, retry: () => {} }),
}))
vi.mock('./state/stats', () => ({ campusStatsAtom: {} }))
vi.mock('./state/web', () => ({ stepMapAtom: 'step-map' }))
vi.mock('./useDark', () => ({ useDark: () => false }))

let view: ReactTestRenderer | undefined
let state!: StatsView
const reveal = vi.fn()
const directions = vi.fn()
function Harness({ link }: { link?: StatsLink }) {
  const stats = useCampusStats(true, link, reveal)
  useEffect(() => {
    state = stats
  })
  return <CampusStatsPanel view={stats} search={<input aria-label="Starting point" />} onDirections={directions} />
}
async function open(query = '') {
  await act(async () => {
    view = create(
      <MemoryRouter>
        <Harness link={query ? readStatsLink(new URLSearchParams(query)) : undefined} />
      </MemoryRouter>,
    )
  })
  return view!.root
}
const textOf = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textOf).join('')
const words = () => textOf(view!.root)
const button = (name: string) => view!.root.findAllByType('button').find((b) => textOf(b).includes(name))!
const press = (name: string) => act(async () => button(name).props.onClick())

afterEach(async () => {
  await act(async () => view?.unmount())
  view = undefined
  data = stats
  vi.clearAllMocks()
})

it('lists the closest of each kind from a point, and draws the one chosen', async () => {
  await open()
  expect(words()).toContain('Choose any point on a floor')
  await act(async () => state.stand({ storey: '1', at: [1, 1] }))
  expect(words()).toContain('Beside 08-101')
  expect(words()).toContain('11 m')
  expect(words()).toContain('No walk to a lift')
  expect(words()).not.toContain('unconfirmed')
  expect(words()).toContain('No way there without a lift')
  expect(words()).toContain('Stair door, not used in directions')
  expect(state.walk?.to.number).toBe('08-103')

  await press('08-104')
  expect(state.walk?.to.number).toBe('08-104')
  expect(reveal).toHaveBeenLastCalledWith('1', [
    [0, 0],
    [22, 0],
  ])
  await press('Way out')
  expect(state.walk?.to.name).toBe('North entrance')
  await press('Directions')
  expect(directions).toHaveBeenCalledOnce()
})

it('avoids stairs without calling the way step-free', async () => {
  await open('floor=1&room=rm-08-101')
  await press('Avoids stairs')
  expect(nearest).toHaveBeenLastCalledWith(expect.anything(), 'stairs', 'nosteps', expect.any(Number))
  expect(words()).toContain('No walk that avoids stairs to a lift')
  expect(words()).not.toMatch(/step-free/i)
  expect(words()).toContain('follow the posted exit signs')
})

it('says so plainly when a place has no walk or a link no longer matches', async () => {
  await open('floor=1&room=rm-08-199')
  expect(words()).toContain('No walk from here')
  await act(async () => state.stand({ storey: '1', at: [-90, 0] }))
  expect(words()).toContain('Not on a floor')
  await act(async () => state.stand({ storey: '1', key: 'rm-08-150' }))
  expect(words()).toContain('08-150')
  await act(async () => state.stand({ storey: '1', key: 'rm-gone' }))
  expect(words()).toContain('Room not found')
})

it('opens the longest walk from a link, once, and lets a point replace it', async () => {
  await open('longest=1&building=08')
  expect(words()).toContain('Furthest indoor walk')
  expect(words()).toContain('200 m')
  expect(words()).toContain('2 lifts, 5 floors')
  expect(reveal).toHaveBeenCalledOnce()
  await act(async () => state.stand({ storey: '1', at: [0, 0] }))
  expect(words()).not.toContain('Furthest indoor walk')
  expect(state.link).toMatchObject({ from: { storey: '1' } })
  expect(state.link.longest).toBeUndefined()
})

it('colours the rooms only when asked, and leaves the figures to their own page', async () => {
  await open()
  expect(state.tint).toBeUndefined()
  const group = view!.root.findByProps({ role: 'group', 'aria-label': 'Colour rooms by walk to' })
  await act(async () => group.findAllByType('button')[2].props.onClick())
  expect(state.tint?.get('1')?.get('08-199')).toBe(state.classes?.missed)
  expect(state.tint?.get('1')?.get('08-101')).toBe(state.classes?.colour(11))
  expect(view!.root.findByType('a').props.href).toBe('/dev/indoor-maps/stats?nearest=exit')
})

it('shows that it is measuring until the figures arrive', async () => {
  data = undefined
  await open('floor=1&room=rm-08-101')
  expect(words()).toContain('Measuring the campus')
  expect(words()).not.toContain('Choose any point')
})
