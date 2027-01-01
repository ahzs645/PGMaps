import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { offsetPoint, siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { CIVIC_BOUNDS, loadCivic, loadRoofs, ROOF_BOUNDS } from '../data'
import { compareGround } from '../ground'
import { boundsPolygon, createStudy } from '../study'
import type { LngLat } from '../types'

const centre: LngLat = [-122.75, 53.91]
const site = siteRectangle(centre, 100, 100)
const block = { geometry: siteRectangle(centre, 20, 10), floors: null, heightM: null }

afterEach(() => vi.unstubAllGlobals())

describe('ground coverage', () => {
  it('dissolves overlaps without relying on floor counts or heights and counts every repeated copy', () => {
    const baseline = [block]
    const shifted = { geometry: siteRectangle(offsetPoint(centre, 10, 0), 20, 10) }
    const result = compareGround({ site, baseline, proposed: [block, block, shifted] })
    expect(result.existing).toMatchObject({ repeatedM2: 0, coveredM2: expect.closeTo(200) })
    expect(result.proposed).toMatchObject({
      coveredM2: expect.closeTo(300),
      repeatedM2: expect.closeTo(300),
      uncoveredM2: expect.closeTo(9700),
      netCoverage: expect.closeTo(0.03, 5),
    })
  })

  it('clips to both outer and inner site edges, retaining courtyards and empty sites', () => {
    const mask = siteRectangle(centre, 20, 20)
    mask.coordinates.push(siteRectangle(offsetPoint(centre, 6, 0), 2, 2).coordinates[0])
    const geometry = siteRectangle(centre, 30, 10)
    geometry.coordinates.push(siteRectangle(centre, 4, 4).coordinates[0])
    const { existing, proposed } = compareGround({ site: mask, baseline: [], proposed: [{ geometry }] })
    expect(existing).toMatchObject({ netCoverage: 0, coveredM2: 0, uncoveredM2: expect.closeTo(396) })
    expect(proposed).toMatchObject({ coveredM2: expect.closeTo(180), uncoveredM2: expect.closeTo(216), repeatedM2: 0 })
  })

  it('preserves valid measurements when the other scenario exceeds the vertex budget', () => {
    const result = compareGround({ site, baseline: [block], proposed: Array(1600).fill(block) })
    expect(result.existing).toMatchObject({ coveredM2: expect.closeTo(200) })
    expect(result.proposed).toMatchObject({ error: expect.stringContaining('8,000') })
  })

  it.each([
    ['civic', CIVIC_BOUNDS, 11, 29267.69, 903.9],
    ['campus', ROOF_BOUNDS, 64, 9654.53, 0],
  ] as const)('measures mapped ground once for the %s example', async (source, bounds, count, covered, repeated) => {
    const file = await readFile(
      source === 'civic'
        ? new URL('../../../../public/data/citypg/civic_facility_buildings.geojson', import.meta.url)
        : new URL('../../dev-lidar/buildings.generated.city.jsonl', import.meta.url),
    )
    vi.stubGlobal('fetch', async () => new Response(file))
    const records = await (source === 'civic' ? loadCivic() : loadRoofs())
    const study = createStudy({
      site: boundsPolygon(bounds),
      baseline: records,
      proposed: records,
      floorHeightM: 3.2,
      corridor: null,
    })
    expect(study.baseline).toHaveLength(count)
    const { existing, proposed } = compareGround(study)
    expect(existing).toBe(proposed)
    expect(existing).toMatchObject({
      coveredM2: expect.closeTo(covered, 1),
      repeatedM2: expect.closeTo(repeated, 1),
      uncoveredM2: expect.closeTo(study.areaM2 - covered, 1),
      netCoverage: expect.closeTo(covered / study.areaM2, 6),
    })
  })
})
