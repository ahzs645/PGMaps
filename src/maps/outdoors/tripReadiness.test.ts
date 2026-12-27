import { describe, expect, it } from 'vitest'
import { planTiles } from '@/lib/fieldNotes/streetTiles'
import { createEmptyPlan, type OutdoorsPlan } from './planModel'
import {
  conditionsItem,
  mapsItem,
  outsideMaps,
  phoneItems,
  planBounds,
  planDestinations,
  planItemsToCheck,
  readinessSummary,
  sortReadiness,
  type SavedStreets,
} from './tripReadiness'

const now = new Date(2026, 11, 27, 9)
const plan = (patch: Partial<OutdoorsPlan>): OutdoorsPlan => ({ ...createEmptyPlan(), ...patch })
const camp = { id: 'a', name: 'Creek camp', kind: 'camp' as const, lng: -122.75, lat: 53.92 }
const route = (coordinates: [number, number][]) => ({ id: 'r', name: 'Ridge', kind: 'route' as const, coordinates })
const streets = (
  name: string,
  bounds: [number, number, number, number],
  skip?: (x: number) => boolean,
): SavedStreets => ({
  name,
  zoom: 14,
  tiles: new Set(
    planTiles(bounds, 14)
      .tiles.filter((t) => t.z === 14 && !skip?.(t.x))
      .map((t) => t.id),
  ),
})
const west = streets('West', [-122.9, 53.85, -122.7, 53.95])
const east = streets('East', [-122.7, 53.85, -122.5, 53.95])

describe('offline map coverage', () => {
  it('follows a line across adjoining maps and names what lies outside', () => {
    const trip = plan({
      waypoints: [camp],
      routes: [
        route([
          [-122.88, 53.9],
          [-122.52, 53.9],
        ]),
      ],
    })
    const places = planDestinations(trip)
    expect(mapsItem(places, [west, east])).toMatchObject({ state: 'ready' })
    expect(outsideMaps(places, [west]).map((d) => d.label)).toEqual(['Ridge'])
    expect(mapsItem(places, [west]).detail).toMatch(/Ridge · beyond West/)
    expect(planBounds(trip)).toEqual([-122.88, 53.9, -122.52, 53.92])
  })
  it('finds a gap inside a clipped map that both ends of the line miss', () => {
    const middle = Math.floor(((-122.8 + 180) / 360) * 2 ** 14)
    const clipped = streets('Clipped', [-122.9, 53.85, -122.7, 53.95], (x) => x === middle)
    const line = planDestinations(
      plan({
        routes: [
          route([
            [-122.88, 53.9],
            [-122.72, 53.9],
          ]),
        ],
      }),
    )
    expect(outsideMaps(line, [clipped])).toHaveLength(1)
  })
  it('says when there is nothing to check, no map, or a map that cannot be read', () => {
    expect(mapsItem([], [west]).state).toBe('note')
    const places = planDestinations(plan({ waypoints: [camp] }))
    expect(mapsItem(places, []).state).toBe('check')
    expect(mapsItem(places, [west], ['Old area'])).toMatchObject({ state: 'check', detail: /Old area/ })
  })
})

describe('forecast', () => {
  const saved = (staleAt: string, expiresAt: string) => [
    {
      name: 'Pass',
      pack: { sources: ['weather' as const], bytes: 1, generation: 1, staleAt, expiresAt, selector: 'bounds' as const },
    },
  ]
  const at = (day: number, hour = 9) => new Date(2026, 11, day, hour).toISOString()
  it('is current, old, expired, or too short for the trip', () => {
    const trip = plan({ startDate: '2026-12-30' })
    expect(conditionsItem(trip, [], now).state).toBe('note')
    expect(conditionsItem(trip, saved(at(27, 11), at(31)), now)).toMatchObject({ state: 'ready' })
    expect(conditionsItem(trip, saved(at(27, 8), at(31)), now).title).toMatch(/old/)
    expect(conditionsItem(trip, saved(at(26), at(27, 8)), now).title).toMatch(/expired/)
    expect(conditionsItem(trip, saved(at(27, 11), at(29)), now).title).toMatch(/before the trip/)
  })
})

it('reads the dates and camps of the plan', () => {
  const ids = (p: OutdoorsPlan) => planItemsToCheck(p, now).map((i) => i.id)
  expect(ids(plan({ startDate: '2026-12-27' }))).toEqual([])
  expect(ids(plan({ startDate: '2026-12-20', endDate: '2026-12-26' }))).toEqual(['dates'])
  expect(planItemsToCheck(plan({ waypoints: [camp] }), now)[0]).toMatchObject({ id: 'camps', state: 'note' })
})

it('reads the phone, leaves out what it does not say, and puts problems first', () => {
  const good = { on: true, granted: true, precise: true, background: true }
  const states = (state: Parameters<typeof phoneItems>[0]) => phoneItems(state).map((i) => i.id + ' ' + i.state)
  expect(states({ location: good })).toEqual(['location ready'])
  expect(states({ location: { ...good, precise: false }, battery: 0.5, freeBytes: 4e8 })).toEqual([
    'location check',
    'battery check',
    'storage check',
  ])
  expect(states({ location: { ...good, background: false }, battery: 0.5, charging: true, freeBytes: 2e10 })).toEqual([
    'location note',
    'battery ready',
    'storage ready',
  ])
  const mixed = phoneItems({ location: { ...good, background: false }, battery: 0.95, lowPower: true })
  expect(sortReadiness(mixed).map((i) => i.id)).toEqual(['battery', 'location'])
  expect(readinessSummary(mixed)).toBe('1 thing to sort out')
  expect(readinessSummary(phoneItems({ location: good }))).not.toMatch(/ready to go|safe/i)
})
