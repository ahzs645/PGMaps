import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { offsetPoint, siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { fetchJson } from '@/lib/fetchJson'
import { CIVIC_BOUNDS, loadCivic, loadRoofs, ROOF_BOUNDS } from '../data'
import { boundsPolygon, createStudy } from '../study'
import type { LngLat, SiteBuilding } from '../types'
import { cityBoundary, CONSTRAINTS, readConstraintSource, type Source } from './model'
import { clipConstraints } from './overlay'
import { constraintReport } from './report'

const centre: LngLat = [-122.75, 53.91]
function rectangle(x: number, width: number, height = 100) {
  return siteRectangle(offsetPoint(centre, x, 0), width, height)
}
const site = rectangle(0, 100)
const city = rectangle(0, 500, 500)
const building: SiteBuilding = {
  id: 'A',
  name: 'Facility',
  geometry: rectangle(-20, 10, 10),
  heightM: null,
  floors: null,
  use: null,
  source: 'Test',
}
function studyAt(site: GeoJSON.Polygon, baseline: SiteBuilding[], proposed = baseline) {
  return createStudy({ site, baseline, proposed, corridor: null, floorHeightM: 3.2 })
}
function collection(...shapes: GeoJSON.Polygon[]): Source {
  return {
    type: 'FeatureCollection',
    features: shapes.map((geometry) => ({ type: 'Feature', geometry, properties: {} })),
  }
}
const study = studyAt(site, [building], [{ ...building, geometry: rectangle(30, 10, 10) }])
const input = { site, study, city, source: collection(rectangle(-40, 40), rectangle(-20, 40)), layer: 'flood' as const }

afterEach(() => vi.unstubAllGlobals())

describe('site constraints', () => {
  it('clips outside land and dissolves overlapping planning polygons before computing share and footprint counts', () => {
    const result = clipConstraints(input)
    if (result.coverage === 'outside') throw Error('Expected coverage')
    expect(result).toMatchObject({
      coverage: 'full',
      totalM2: expect.closeTo(10000),
      mappedM2: expect.closeTo(5000),
      share: expect.closeTo(0.5),
    })
    expect(result.existing?.hits).toHaveLength(1)
    expect(result.proposed?.hits).toHaveLength(0)
    const exported = constraintReport(result)
    expect(exported.metadata).toMatchObject({
      source_layer: expect.stringMatching(/FeatureServer\/51$/),
      limitations: expect.stringContaining('Advisory'),
      inventories: [
        { scenario: 'existing', assessed_records: 1, intersecting_records: 1 },
        { scenario: 'proposed', assessed_records: 1, intersecting_records: 0 },
      ],
    })
    expect(exported.features.map((f) => f.properties?.kind)).toEqual([
      'assessed_site',
      'planning_overlap',
      'footprint_overlap',
    ])
  })

  it('excludes planning and site holes, and requires area beyond touching an edge', () => {
    const zone = rectangle(0, 80)
    zone.coordinates.push(rectangle(-20, 10, 10).coordinates[0])
    const mask = rectangle(0, 100)
    mask.coordinates.push(rectangle(5, 10, 10).coordinates[0])
    const touching = { ...building, id: 'B', geometry: rectangle(45, 10, 10) }
    const result = clipConstraints({ ...input, study: studyAt(mask, [building, touching]), source: collection(zone) })
    expect(result).toMatchObject({
      totalM2: expect.closeTo(9900),
      mappedM2: expect.closeTo(7800),
      existing: { eligible: 2, hits: [] },
    })
  })

  it('distinguishes partial assessment from outside or unavailable coverage', () => {
    const result = clipConstraints({ ...input, city: rectangle(-25, 50), source: collection(rectangle(-40, 20)) })
    if (result.coverage !== 'partial') throw Error('Expected partial coverage')
    expect(result).toMatchObject({
      assessedM2: expect.closeTo(5000),
      share: expect.closeTo(0.4),
      existing: { eligible: 1 },
      proposed: { eligible: 0 },
    })
    expect(constraintReport(result).metadata.share_of_site).toBeNull()
    expect(clipConstraints({ ...input, city: rectangle(500, 100) })).toEqual({ coverage: 'outside', layer: 'flood' })
    expect(() => readConstraintSource(collection())).toThrow()
    expect(() => readConstraintSource(null)).toThrow()
    expect(() => clipConstraints({ ...input, source: collection() })).toThrow(/missing/)
    const empty: GeoJSON.Polygon = { type: 'Polygon', coordinates: [[centre, centre, centre, centre]] }
    expect(() => clipConstraints({ ...input, source: collection(empty) })).toThrow(/no area/)
    const invalid = rectangle(0, 10)
    invalid.coordinates[0].pop()
    expect(() => clipConstraints({ ...input, source: collection(invalid) })).toThrow(/incomplete/)
  })

  it('checks the municipal snapshots at both presets and at a positive wildfire site', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      const path = url.includes('buildings.generated.city.jsonl')
        ? new URL('../../dev-lidar/buildings.generated.city.jsonl', import.meta.url)
        : new URL(`../../../../public${url}`, import.meta.url)
      return new Response(await readFile(path))
    })
    const pg = await cityBoundary(new AbortController().signal)
    const flood = readConstraintSource(await fetchJson(CONSTRAINTS.flood.source))
    const wildfire = readConstraintSource(await fetchJson(CONSTRAINTS.wildfire.source))
    const downtown = studyAt(boundsPolygon(CIVIC_BOUNDS), await loadCivic())
    const campus = studyAt(boundsPolygon(ROOF_BOUNDS), await loadRoofs())
    const result = clipConstraints({ city: pg, study: downtown, layer: 'flood', source: flood })
    if (result.coverage !== 'full') throw Error('Expected full civic coverage')
    expect(result.mappedM2).toBeCloseTo(177733.8, 1)
    expect(result.share).toBeCloseTo(0.513784, 5)
    expect(result.existing?.hits).toHaveLength(10)
    expect(result.existing?.eligible).toBe(11)
    expect(clipConstraints({ city: pg, study: campus, layer: 'flood', source: flood })).toMatchObject({
      coverage: 'full',
      mappedM2: 0,
      existing: { eligible: 64, hits: [] },
    })
    for (const preset of [downtown, campus]) {
      expect(clipConstraints({ city: pg, study: preset, layer: 'wildfire', source: wildfire })).toMatchObject({
        coverage: 'full',
        mappedM2: 0,
      })
    }
    const north = studyAt(boundsPolygon([-122.75551426, 53.9310887, -122.74551426, 53.9390887]), [])
    expect(clipConstraints({ city: pg, study: north, layer: 'wildfire', source: wildfire })).toMatchObject({
      coverage: 'full',
      share: expect.closeTo(0.4089, 3),
    })
  }, 15000)
})
