import { afterEach, describe, expect, it, vi } from 'vitest'
import { offsetPoint, siteRectangle } from '@pgmaps/geo-toolkit/planning'
import * as study from './study'
import type { LngLat, SiteBuilding, UrbanScenario } from './types'
import { readBuildings, readFootprint, readScenario } from './validation'

const centre: LngLat = [-122.8, 53.9]
const initial: UrbanScenario = {
  site: siteRectangle(centre, 500, 500),
  baseline: [],
  proposed: [],
  floorHeightM: 3.2,
  corridor: null,
}
const building: SiteBuilding = {
  id: '1',
  name: 'Hall',
  source: 'Design',
  geometry: siteRectangle(centre, 20, 15),
  heightM: null,
  floors: 2,
  use: null,
}

afterEach(() => vi.restoreAllMocks())

describe('multipart footprints', () => {
  it('skips overlays of disjoint strips despite their overlapping bounding boxes', () => {
    const overlay = vi.spyOn(study, 'intersectionAreaM2')
    const coordinates = Array.from({ length: 130 }, (_, i) => {
      const y = i * 0.00002
      return [
        [
          [0, y],
          [0.01, 0.01 + y],
          [0.00001, y],
          [0, y],
        ],
      ]
    })
    const shape = { type: 'MultiPolygon', coordinates }
    expect(readFootprint(shape)).toEqual(shape)
    expect(overlay).not.toHaveBeenCalled()
    expect(() => readFootprint({ ...shape, coordinates: [...coordinates, coordinates[0]] })).toThrow(/overlap/)
    expect(overlay).toHaveBeenCalledOnce()
  })

  it('allows a separate part within a courtyard, but rejects overlaps at the courtyard edge', () => {
    const square = (size: number, east = 0) => siteRectangle(offsetPoint(centre, east, 0), size, size).coordinates[0]
    const courtyard = [square(80), square(40)]
    const island = (east: number) =>
      readFootprint({ type: 'MultiPolygon', coordinates: [courtyard, [square(10, east)]] })
    expect(() => island(0)).not.toThrow()
    expect(() => island(18)).toThrow(/overlap/)
  })

  it('handles many disjoint holes and still detects nested or crossing holes in either order', () => {
    const frame = [
      [0, 0],
      [0.02, 0],
      [0.02, 0.02],
      [0, 0.02],
      [0, 0],
    ]
    const triangle = (x: number, y: number, size: number) => [
      [x, y],
      [x + size, y],
      [x, y + size],
      [x, y],
    ]
    const holes = Array.from({ length: 490 }, (_, i) =>
      triangle(0.0002 + (i % 25) * 0.0007, 0.0002 + Math.floor(i / 25) * 0.0007, 0.0003),
    )
    const check = (...rings: number[][][]) => readFootprint({ type: 'Polygon', coordinates: [frame, ...rings] })
    expect(check(...holes).coordinates).toHaveLength(491)
    const nested = triangle(0.00025, 0.00025, 0.00005)
    expect(() => check(...holes, nested)).toThrow(/overlap/)
    expect(() => check(nested, ...holes)).toThrow(/overlap/)
    expect(() => check(...holes, triangle(0.0001, 0.0003, 0.0003))).toThrow(/cross/)
  })
})

describe('immutable building edits', () => {
  it('retains validated geometry by ID across attribute edits and reordering, while validating all changed fields', () => {
    const prior = readBuildings([building, { ...building, id: '2' }])
    const updated = { ...prior[0], floors: 3, use: ' Education ' }
    const result = readBuildings([prior[1], updated], prior)
    expect(result[0]).toBe(prior[1])
    expect(result[1]).toMatchObject({ floors: 3, use: 'Education' })
    expect(result[1].geometry).toBe(prior[0].geometry)
    expect(prior[0].floors).toBe(2)
    expect(() => readBuildings([{ ...updated, floors: -1 }], prior)).toThrow(/floors/)
    expect(() => readBuildings([{ ...updated, geometry: null }], prior)).toThrow(/footprints/)
    expect(readBuildings([{ ...updated, id: '3' }], prior)[0].geometry).not.toBe(prior[0].geometry)
    expect(readBuildings([updated])[0].geometry).not.toBe(prior[0].geometry)
  })

  it('counts every retained part and hole against the total vertex budget', () => {
    const ring = (radius: number) => {
      const points = Array.from({ length: 499 }, (_, i) => {
        const angle = (i * 2 * Math.PI) / 499
        return [radius * Math.cos(angle), radius * Math.sin(angle)]
      })
      return [...points, points[0]]
    }
    const coordinates = [
      [ring(0.006), ring(0.005)],
      [ring(0.004), ring(0.003)],
    ]
    const geometry = readFootprint({ type: 'MultiPolygon', coordinates })
    const prior = Array.from({ length: 30 }, (_, index) => ({ ...building, geometry, id: String(index) }))
    const changed = prior.map((record) => ({ ...record, floors: 4 }))
    expect(readBuildings(changed, prior)).toHaveLength(30)
    const extra = { ...building, id: 'new' }
    expect(() => readBuildings([...changed, extra], prior)).toThrow(/60,000/)
    expect(() => readBuildings([extra, ...prior], prior)).toThrow(/60,000/)
  })
})

describe('street placement', () => {
  it('accepts both endpoint lengths from local offsets but rejects genuinely out-of-range streets', () => {
    const length = (metres: number) => readScenario({ ...initial, corridor: [centre, offsetPoint(centre, 0, metres)] })
    for (const metres of [1, 20_000]) expect(() => length(metres)).not.toThrow()
    for (const metres of [0, 0.999, 20_000.1]) expect(() => length(metres)).toThrow(/1 m to 20 km/)
  })

  it('requires street edges to project in the same longitude range as the site, including after a site move', () => {
    const west = siteRectangle([-175, 0], 500, 500)
    const east = siteRectangle([175, 0], 500, 500)
    const valid = readScenario({
      ...initial,
      site: west,
      corridor: [
        [-175, 0],
        [-175, 0.001],
      ],
    })
    expect(() => readScenario({ ...valid, site: east }, valid)).toThrow(/antimeridian/)
    expect(() => readScenario({ ...valid, site: east, corridor: null }, valid)).not.toThrow()
    // Both endpoints fit the projection but the full width does not.
    expect(() =>
      readScenario({
        ...initial,
        site: east,
        corridor: [
          [-4.9999, 0],
          [-4.9999, 0.001],
        ],
      }),
    ).toThrow(/antimeridian/)
    expect(() =>
      readScenario({
        ...initial,
        site: east,
        corridor: [
          [179.9999, 0],
          [179.9999, 0.001],
        ],
      }),
    ).toThrow(/antimeridian/)
  })
})
