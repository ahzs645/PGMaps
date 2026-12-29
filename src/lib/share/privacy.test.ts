import { describe, expect, it } from 'vitest'
import { contentHash } from '../library/hash'
import { listToShare, privateItems } from '../library/privacy'
import { listEnvelope } from '../library/share'
import type { LibraryItem, LibraryList } from '../library/model'
import { privatePlan } from '@/maps/outdoors/planPrivacy'
import { createEmptyPlan, normalizeOutdoorsPlan, planToGeoJson, roundCoordinate } from '@/maps/outdoors/planModel'
import {
  PRIVATE_COPY,
  SHARE_ALL,
  TRIM_METRES,
  describeLeftOut,
  isPrivate,
  metresBetween,
  readSharePrivacy,
  trimLine,
  trimmedRange,
} from './privacy'

/** Points going north from the start, `step` metres apart. */
const north = (metres: number, step = 50, lng = -122.75, lat = 53.9): [number, number][] =>
  Array.from({ length: Math.floor(metres / step) + 1 }, (_, i) => [lng, roundCoordinate(lat + (i * step) / 111_195)])

describe('trimLine', () => {
  it('cuts both ends at 200 m', () => {
    const line = north(2000)
    const cut = trimLine(line)!
    expect(metresBetween(line[0], cut[0])).toBeCloseTo(TRIM_METRES, 0)
    expect(metresBetween(line.at(-1)!, cut.at(-1)!)).toBeCloseTo(TRIM_METRES, 0)
  })

  it('cuts between vertices, so a two-point line keeps its middle', () => {
    const line = north(5000, 5000)
    const cut = trimLine(line)!
    expect(cut).toHaveLength(2)
    expect(metresBetween(cut[0], cut[1])).toBeCloseTo(4600, -1)
  })

  it('goes by the circle, not the length walked at camp', () => {
    const camp: [number, number][] = Array.from({ length: 60 }, (_, i) => [-122.75 + (i % 2) * 0.0003, 53.9])
    const cut = trimLine([...camp, ...north(2000)])!
    for (const p of cut) expect(metresBetween(camp[0], p)).toBeGreaterThan(TRIM_METRES - 1)
  })

  it('has nothing left of a short line or a loop inside the circle', () => {
    expect(trimLine(north(350))).toBeNull()
    expect(trimLine(north(150))).toBeNull()
    expect(trimmedRange(north(350))).toBeNull()
  })

  it('gives whole fixes for a recording', () => {
    const line = north(1000)
    const [from, to] = trimmedRange(line)!
    expect(from).toBe(4)
    expect(to).toBe(line.length - 4)
  })
})

describe('the stored choice', () => {
  it('is off unless it can be read', () => {
    expect(readSharePrivacy(null)).toEqual(SHARE_ALL)
    expect(readSharePrivacy({ places: 'x', hideNotes: 'yes' })).toEqual(SHARE_ALL)
    expect(readSharePrivacy(PRIVATE_COPY)).toEqual(PRIVATE_COPY)
    expect(isPrivate(SHARE_ALL)).toBe(false)
  })
})

const plan = normalizeOutdoorsPlan({
  ...createEmptyPlan(),
  name: 'Trip',
  notes: 'secret plan',
  wmus: [{ id: '7-42' }],
  viewport: { center: [-122.75, 53.9], zoom: 14 },
  waypoints: [
    { id: 'c', kind: 'camp', name: 'Camp', lng: -122.75, lat: 53.9, notes: 'secret spring' },
    { id: 'h', kind: 'hazard', name: 'Washout', lng: -122.75, lat: 53.95, notes: 'secret detour' },
  ],
  routes: [{ id: 'r', kind: 'route', name: 'Out', coordinates: north(8000, 400), notes: 'secret gate' }],
  areas: [
    {
      id: 'a',
      kind: 'hunt-area',
      name: 'Basin',
      rings: [
        [
          [-122.8, 53.9],
          [-122.7, 53.9],
          [-122.7, 54],
          [-122.8, 53.9],
        ],
      ],
    },
  ],
})!

describe('an outdoors plan', () => {
  it('is the same object while nothing is left out', () => {
    expect(privatePlan(plan, SHARE_ALL).plan).toBe(plan)
  })

  it('shares routes only, with no trace of the rest', () => {
    const { plan: copy, left } = privatePlan(plan, PRIVATE_COPY)
    const text = JSON.stringify(copy) + JSON.stringify(planToGeoJson(copy))
    expect(text).not.toMatch(/secret|7-42|Camp|Washout|Basin/)
    expect(copy.viewport).toBeUndefined()
    expect(copy.routes).toHaveLength(1)
    expect(describeLeftOut(left)).toBe('Left out 2 places, 1 area and 2 notes. Trimmed 1 line.')
    // The plan the person keeps is untouched.
    expect(plan.waypoints).toHaveLength(2)
  })

  it('cuts a route back from a hidden camp even when trimming is off', () => {
    const { plan: copy } = privatePlan(plan, { places: 'no-camps', hideNotes: false, trimEnds: false })
    expect(copy.waypoints.map((w) => w.kind)).toEqual(['hazard'])
    expect(copy.areas).toHaveLength(1)
    const [first] = copy.routes[0].coordinates
    expect(metresBetween([-122.75, 53.9], first)).toBeGreaterThan(TRIM_METRES - 2)
    // Its far end is nowhere near the camp.
    expect(copy.routes[0].coordinates.at(-1)).toEqual(plan.routes[0].coordinates.at(-1))
  })
})

const item = (over: Partial<LibraryItem>): LibraryItem => {
  const made = {
    id: 'x',
    createdAt: '2026-12-26T00:00:00Z',
    updatedAt: '2026-12-26T00:00:00Z',
    revision: 1,
    title: '',
    notes: '',
    tags: [],
    folderId: null,
    contentHash: '',
    ...over,
  } as LibraryItem
  return { ...made, contentHash: contentHash(made) }
}
const track = item({
  id: 't',
  kind: 'track',
  title: 'Walk',
  notes: 'secret',
  originHash: '0123456789abcdef',
  geometry: { type: 'LineString', coordinates: north(3000) },
})
const camp = item({
  id: 'c',
  kind: 'waypoint',
  title: 'Spot',
  tags: ['camp'],
  geometry: { type: 'Point', coordinates: [-122.75, 53.9] },
})
const route = item({
  id: 'r',
  kind: 'route',
  title: 'Planned',
  geometry: { type: 'LineString', coordinates: north(3000, 50, -122.5) },
})
const list: LibraryList = {
  id: 'l',
  createdAt: '2026-12-26T00:00:00Z',
  updatedAt: '2026-12-26T00:00:00Z',
  revision: 1,
  name: 'List',
  description: 'secret list',
  folderId: null,
  itemIds: ['t', 'c', 'r'],
}
const records = { items: [track, camp, route] }

describe('a library list', () => {
  it('is unchanged by default', () => {
    const same = listToShare(list, records, 'share1')
    expect(same.list).toBe(list)
    expect(same.items).toEqual([track, camp, route])
    expect(same.shareId).toBe('share1')
  })

  it('carries no note, camp, original hash or full copy id', () => {
    const copy = listToShare(list, records, 'share1', PRIVATE_COPY)
    const text = JSON.stringify(listEnvelope(copy.list, copy.items, copy.shareId))
    expect(text).not.toMatch(/secret|Spot|0123456789abcdef/)
    expect(text).not.toContain(track.contentHash)
    expect(copy.shareId).not.toBe('share1')
    expect(copy.left).toMatchObject({ places: 1, notes: 2, trimmed: 1 })
  })

  it('trims recorded tracks, not planned routes', () => {
    const { items } = privateItems([track, route], { ...SHARE_ALL, trimEnds: true })
    expect(items[1].geometry).toEqual(route.geometry)
    expect(items[0].geometry).not.toEqual(track.geometry)
  })
})
