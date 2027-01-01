import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pointInPolygon } from '@pgmaps/geo-toolkit/calculations'
import { offsetPoint, siteRectangle, solarDay, solarPosition } from '@pgmaps/geo-toolkit/planning'
import { loadRoofs, ROOF_BOUNDS } from '../data'
import { boundsPolygon, createStudy } from '../study'
import type { LngLat } from '../types'
import { groundExposure } from './exposure'
import { studyShade, type ShadeInput } from './shadows'

const centre: LngLat = [-122.813, 53.893]
const site = siteRectangle(centre, 100, 100)
const sun = { azimuth: 90, altitude: 45 }
const block = { geometry: siteRectangle(centre, 20, 10), heightM: 10, floors: null }
const setup: ShadeInput = { site, buildings: [block], floorHeightM: 3, sun }

afterEach(() => vi.unstubAllGlobals())

describe('projected ground shade', () => {
  it('dissolves overlapping shadows, removes all bases and reports unknown and estimated heights', () => {
    const other = { geometry: siteRectangle(offsetPoint(centre, -17.5, 0), 5, 10), heightM: null, floors: null }
    const duplicate = { ...block, heightM: null, floors: 3 }
    const result = studyShade({ ...setup, buildings: [block, duplicate, other] })
    expect(result).toMatchObject({ supplied: 1, estimated: 1, missing: 1 })
    expect(result.longestM).toBeCloseTo(10)
    expect(result.openM2).toBeCloseTo(9750)
    expect(result.shadedM2).toBeCloseTo(50)
    expect(pointInPolygon(result.geometry, ...offsetPoint(centre, -12, 0))).toBe(true)
    expect(pointInPolygon(result.geometry, ...offsetPoint(centre, -17, 0))).toBe(false)
  })

  it('clips shade to a site and leaves excluded land unshaded', () => {
    const parcel = siteRectangle(centre, 30, 30)
    parcel.coordinates.push(siteRectangle(offsetPoint(centre, -12, 0), 2, 2).coordinates[0])
    const result = studyShade({ ...setup, site: parcel })
    expect(result.openM2).toBeCloseTo(696)
    expect(result.shadedM2).toBeCloseTo(46)
    expect(pointInPolygon(result.geometry, ...offsetPoint(centre, -12, 0))).toBe(false)
    expect(pointInPolygon(result.geometry, ...offsetPoint(centre, -16, 0))).toBe(false)
  })

  it('casts a shadow inside an open courtyard as well as outside the building', () => {
    const geometry = siteRectangle(centre, 20, 20)
    geometry.coordinates.push(siteRectangle(centre, 10, 10).coordinates[0])
    const result = studyShade({ ...setup, buildings: [{ geometry, heightM: 3, floors: null }] })
    expect(result.openM2).toBeCloseTo(9700)
    expect(result.shadedM2).toBeCloseTo(90)
    expect(pointInPolygon(result.geometry, ...offsetPoint(centre, 3, 0))).toBe(true)
    expect(pointInPolygon(result.geometry, ...centre)).toBe(false)
  })

  it('preserves a concave footprint recess without shading the entire gap', () => {
    // A west-facing C. The upper and lower arms extend 10 m beyond the inner wall.
    const corners = [
      [-10, -10],
      [10, -10],
      [10, 10],
      [-10, 10],
      [-10, 5],
      [0, 5],
      [0, -5],
      [-10, -5],
      [-10, -10],
    ]
    const ring = corners.map(([x, y]) => offsetPoint(centre, x, y))
    const geometry: GeoJSON.Polygon = { type: 'Polygon', coordinates: [ring] }
    const result = studyShade({ ...setup, buildings: [{ geometry, heightM: 3, floors: null }] })
    expect(result.shadedM2).toBeCloseTo(60)
    expect(pointInPolygon(result.geometry, ...offsetPoint(centre, -2, 0))).toBe(true)
    expect(pointInPolygon(result.geometry, ...offsetPoint(centre, -6, 0))).toBe(false)
    expect(pointInPolygon(result.geometry, ...offsetPoint(centre, -11, 0))).toBe(false)
    expect(pointInPolygon(result.geometry, ...offsetPoint(centre, -11, 7))).toBe(true)
  })

  it('distinguishes zero shade from unsupported heights and rejects unbounded work', () => {
    expect(studyShade({ ...setup, buildings: [{ ...block, heightM: null }] }).shadedM2).toBeNull()
    expect(studyShade({ ...setup, sun: { ...sun, altitude: 90 } }).shadedM2).toBe(0)
    expect(() => studyShade({ ...setup, sun: { ...sun, altitude: 1 } })).toThrow(/elevation/)
    expect(() => studyShade({ ...setup, buildings: Array(1600).fill(block) })).toThrow(/8,000/)
  })

  it('projects the campus roof sample in summer and winter light', async () => {
    const file = await readFile(new URL('../../dev-lidar/buildings.generated.city.jsonl', import.meta.url))
    vi.stubGlobal('fetch', async () => new Response(file))
    const rows = await loadRoofs()
    const study = createStudy({
      site: boundsPolygon(ROOF_BOUNDS),
      baseline: rows,
      proposed: rows,
      corridor: null,
      floorHeightM: 3,
    })
    const forDate = (date: string) =>
      studyShade({
        ...setup,
        site: study.site,
        buildings: study.baseline,
        sun: solarPosition(new Date(date), { lng: centre[0], lat: centre[1] }),
      })
    const summer = forDate('2026-06-21T20:00:00Z')
    const winter = forDate('2026-12-21T20:00:00Z')
    expect(summer.supplied).toBe(64)
    expect(summer.shadedM2).toBeGreaterThan(0)
    expect(winter.shadedM2).toBeGreaterThan(summer.shadedM2!)
    expect(winter.shadedM2).toBeLessThan(winter.openM2)
    const [west, south, east, north] = study.bounds
    const observer = { lng: (west + east) / 2, lat: (south + north) / 2 }
    const twoHoursOfSun = (date: string) => {
      const day = solarDay(date, 'America/Vancouver', observer)!
      const result = groundExposure({
        site: study.site,
        buildings: study.baseline,
        floorHeightM: 3,
        samples: day.samples,
      })
      const points = result.data.features
      const passing = points.filter((p) => p.properties.sun_minutes >= 120).length
      expect(result.supplied).toBe(64)
      expect(passing).toBeGreaterThan(0)
      return passing
    }
    expect(twoHoursOfSun('2026-06-21')).toBeGreaterThan(twoHoursOfSun('2026-12-21'))
  })
})
