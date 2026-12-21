import { expect, it } from 'vitest'
import { distanceKmToGeometry, distanceLabel, nearbyRows } from '@/lib/mapApps/proximity'
import { point, type Place } from '@/lib/mapApps/places'
import { dataDate, freshness, inventory } from '../src/offline/inventory'
import { validArea, type Area } from '../src/offline/area'

const here = { lng: 0, lat: 0 }
const place: Place = { layer: 'Example', title: 'Example', detail: [] }

it('ranks trails by closest segment and keeps original rows for the map even for ties and missing geometry', () => {
  const places: Place[] = [
    place,
    { ...place, geometry: point(0, 1) },
    { ...place, geometry: point(0, -1) },
    {
      ...place,
      geometry: {
        type: 'MultiLineString',
        coordinates: [
          [
            [-4, 0.001],
            [1, 0.001],
          ],
        ],
      },
    },
  ]
  const sorted = nearbyRows(places, here)
  expect(sorted.map((p) => p.row)).toEqual([3, 1, 2, 0])
  expect(sorted[0].km).toBeCloseTo(0.111, 3)
  expect(distanceLabel(sorted[0].km)).toBe('110 m')
  expect(sorted[0].place).toBe(places[3])
  expect(sorted[3].km).toBeUndefined()
  expect(nearbyRows(places).map((p) => p.row)).toEqual([0, 1, 2, 3])
})
it('distinguishes holes, interiors and disconnected polygons', () => {
  const ring = (r: number) => [
    [-r, -r],
    [r, -r],
    [r, r],
    [-r, r],
    [-r, -r],
  ]
  const g: GeoJSON.MultiPolygon = {
    type: 'MultiPolygon',
    coordinates: [[ring(2), ring(1)], [ring(0.1).map(([x, y]) => [x + 4, y])]],
  }
  expect(distanceKmToGeometry(here, g)).toBeCloseTo(111.2, 1)
  for (const lng of [1, 1.2, 4]) expect(distanceKmToGeometry({ lng, lat: 0 }, g)).toBe(0)
  expect(distanceKmToGeometry(here, { type: 'Point', coordinates: [0, 91] })).toBeUndefined()
  expect(distanceKmToGeometry(here, { type: 'GeometryCollection', geometries: [] })).toBeUndefined()
})
it('measures across the date line without treating the other side of the world as inside', () => {
  const g: GeoJSON.Polygon = {
    type: 'Polygon',
    coordinates: [
      [
        [179, -1],
        [-179, -1],
        [-179, 1],
        [179, 1],
        [179, -1],
      ],
    ],
  }
  expect(distanceKmToGeometry({ lng: 179.8, lat: 0 }, g)).toBe(0)
  expect(distanceKmToGeometry(here, g)).toBeGreaterThan(19000)
})

const now = new Date('2026-12-11T20:00:00Z')
const area: Area = {
  name: 'Park',
  id: '4b4b955c-63b1-4e7b-90c0-e4351ca92aaf',
  mode: 'parks',
  savedAt: now.toISOString(),
  bytes: 800,
  tiles: 0,
  records: 1,
  camera: { lng: -122.75, lat: 53.914, z: 12 },
  bounds: [-123, 53, -122, 54],
}
it('only uses known source dates and flags stale observations even on a new download', () => {
  expect(validArea(area)).toBe(true)
  expect(dataDate([place])).toBeUndefined()
  expect(freshness(area, now).source).toBeUndefined()
  const latest = dataDate([
    {
      ...place,
      facts: {
        hours: [
          ['2026-12-10T20', 3],
          ['2026-12-09T10', 10],
          ['invalid', 4],
        ],
      },
    },
  ])
  expect(latest).toEqual({ kind: 'station', date: '2026-12-10T20:00:00Z' })
  const station = { ...area, dataDate: latest }
  expect(validArea(station)).toBe(true)
  expect(freshness(station, now).review).toBe(true)
  expect(freshness(station, new Date(now.getTime() - 1)).review).toBe(false)
  expect(validArea({ ...area, dataDate: { kind: 'reports', date: '2026-15-23' } })).toBe(false)
  expect(
    dataDate([
      {
        ...place,
        facts: {
          drought: [
            ['2026-01-01', 0],
            ['2026-02-01', null],
          ],
        },
      },
    ]),
  ).toEqual({ kind: 'drought', date: '2026-01-01' })
})
it('uses Pacific service day for timetables and separates download age from reporting dates', () => {
  const timetable = {
    ...area,
    dataDate: dataDate([{ ...place, facts: { schedule: { date: '2026-12-11', rows: [] } } }]),
  }
  expect(freshness(timetable, new Date('2026-12-12T06:59:00Z')).review).toBe(false)
  expect(freshness(timetable, new Date('2026-12-12T08:00:00Z')).review).toBe(true)
  const report = {
    ...area,
    dataDate: dataDate([
      {
        ...place,
        facts: { trend: { category: '', from: '2025-07-01', to: '2025-09-01', dates: [], values: [], stride: 1 } },
      },
    ]),
  }
  expect(freshness(report, now)).toMatchObject({ source: 'Reports through 2025-09-01', review: false })
})
it('keeps total usage when sorting or filtering by age and preserves stored order', () => {
  const old = { ...area, savedAt: '2026-11-11T20:00:00Z', bytes: 910 }
  const areas = [area, old]
  expect(inventory(areas, now, 'size').rows[0].area).toBe(old)
  expect(inventory(areas, now, 'old').rows[0].area).toBe(old)
  expect(inventory(areas, now, 'new').rows[0].area).toBe(area)
  const { rows, bytes, review } = inventory(areas, now, 'review')
  expect(rows.map((r) => r.area)).toEqual([old])
  expect({ bytes, review }).toEqual({ bytes: 1710, review: 1 })
  expect(areas[0]).toBe(area)
})
