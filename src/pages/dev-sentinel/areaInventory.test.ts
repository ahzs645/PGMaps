import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchAreaInventory } from './areaInventory'

const signal = new AbortController().signal
const box = (w: number, e: number, s = 53, n = 53.001): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ],
})
const study = box(-123, -122.99)
function stand(geometry: GeoJSON.Polygon, overrides: Record<string, unknown> = {}) {
  return {
    geometry,
    properties: {
      BCLCS_LEVEL_2: 'T',
      PROJ_HEIGHT_1: 2,
      PROJ_AGE_1: 3,
      REFERENCE_YEAR: 2024,
      PROJECTED_DATE: '2025-12-31Z',
      ...overrides,
    },
  }
}
function serve(payload: unknown) {
  const request = vi.fn().mockImplementation(async () => Response.json(payload))
  vi.stubGlobal('fetch', request)
  return request
}
afterEach(() => vi.unstubAllGlobals())

describe('DataBC rank-1 area inventory', () => {
  it('replays the PGMaps WFS snapshot against an independent BC Albers overlay', async () => {
    const area = box(-122.825079, -122.799934, 53.887458, 53.900052)
    const data = JSON.parse(
      readFileSync(new URL('../../../scripts/lidar/sources/volume-vri.geojson', import.meta.url), 'utf8'),
    )
    const request = serve(data)
    const result = await fetchAreaInventory(area, null, signal)
    const params = new URL(request.mock.calls[0][0]).searchParams
    expect(params.get('CQL_FILTER')).toBe("BBOX(GEOMETRY,-122.825079,53.887458,-122.799934,53.900052,'EPSG:4326')")
    expect(params.get('propertyName')?.split(',')).toEqual(
      expect.arrayContaining(['REFERENCE_YEAR', 'PROJECTED_DATE', 'PROJ_HEIGHT_1', 'PROJ_AGE_1', 'GEOMETRY']),
    )
    // Independently clipped with pyproj EPSG:3005 and Shapely, including stand holes.
    expect(result.areaHa).toBeCloseTo(231.72314, 4)
    expect(result.mappedHa).toBeCloseTo(result.areaHa, 5)
    expect(result.treedHa).toBeCloseTo(171.46597, 4)
    expect(result.heightMeters).toBeCloseTo(23.21907, 4)
    expect(result.ageYears).toBeCloseTo(97.41405, 4)
    expect(result.referenceYears).toEqual([2015, 2015])
    expect(result.projectedYears).toEqual([2025, 2025])
    const stale = await fetchAreaInventory(area, 2023, signal)
    expect(stale.staleHa).toBeCloseTo(result.treedHa, 5)
    expect(stale).toMatchObject({ ageYears: null, heightMeters: null, ageHa: 0, heightHa: 0 })
  })
  it('clips islands and holes and keeps zeroes, missing values and non-treed ground separate', async () => {
    const first = box(-123, -122.996)
    first.coordinates.push(box(-122.999, -122.997, 53.00025, 53.00075).coordinates[0])
    const area: GeoJSON.MultiPolygon = {
      type: 'MultiPolygon',
      coordinates: [first.coordinates, box(-122.994, -122.99).coordinates],
    }
    serve({
      features: [
        stand(box(-123.001, -122.996)),
        stand(box(-122.994, -122.993), { PROJ_HEIGHT_1: 0, PROJ_AGE_1: null }),
        stand(box(-122.993, -122.992), { PROJ_HEIGHT_1: null, PROJ_AGE_1: 1 }),
        stand(box(-122.992, -122.991), { BCLCS_LEVEL_2: 'N', PROJ_HEIGHT_1: 30 }),
      ],
    })
    const result = await fetchAreaInventory(area, 2023, signal)
    expect(result.mappedHa / result.areaHa).toBeCloseTo(6 / 7, 4)
    expect(result.treedHa / result.areaHa).toBeCloseTo(5 / 7, 4)
    expect(result.heightHa / result.areaHa).toBeCloseTo(4 / 7, 4)
    expect(result.ageHa / result.areaHa).toBeCloseTo(4 / 7, 4)
    expect(result.heightMeters).toBeCloseTo(1.5, 4)
    expect(result.ageYears).toBeCloseTo(2.5, 4)
  })
  it('counts overlapping input parts only once', async () => {
    serve({ features: [stand(study)] })
    const area: GeoJSON.MultiPolygon = { type: 'MultiPolygon', coordinates: [study.coordinates, study.coordinates] }
    const result = await fetchAreaInventory(area, 2023, signal)
    expect(result.mappedHa).toBeCloseTo(result.areaHa, 5)
    expect(result.heightMeters).toBe(2)
  })
  it.each([
    { REFERENCE_YEAR: 2023 },
    { REFERENCE_YEAR: null },
    { PROJECTED_DATE: null },
    { PROJECTED_DATE: '2021-12-31Z' },
  ])('excludes stale or undated stands %o', async (fields) => {
    serve({ features: [stand(study, fields)] })
    const result = await fetchAreaInventory(study, 2023, signal)
    expect(result.staleHa).toBeCloseTo(result.areaHa, 5)
    expect(result.heightMeters).toBeNull()
    expect(result.ageYears).toBeNull()
  })
  it('distinguishes an inventory gap from service errors, truncation and overlap', async () => {
    serve({ features: [], numberMatched: 0 })
    expect(await fetchAreaInventory(study, null, signal)).toMatchObject({
      mappedHa: 0,
      heightMeters: null,
      ageYears: null,
      referenceYears: null,
    })
    serve({ exceptions: [{}] })
    await expect(fetchAreaInventory(study, null, signal)).rejects.toThrow(/Invalid/)
    serve({ features: [stand(study)], crs: { properties: { name: 'EPSG:3005' } } })
    await expect(fetchAreaInventory(study, null, signal)).rejects.toThrow(/coordinate system/)
    serve({ features: [stand(study)], numberMatched: 2 })
    await expect(fetchAreaInventory(study, null, signal)).rejects.toThrow(/Incomplete/)
    const small = stand(box(-123, -122.999))
    serve({ features: [small, small] })
    await expect(fetchAreaInventory(study, null, signal)).rejects.toThrow(/Overlapping/)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 503 })))
    await expect(fetchAreaInventory(study, null, signal)).rejects.toThrow(/503/)
  })
  it('does not silently shrink a large polygon or request cancelled work', async () => {
    const request = serve({})
    await expect(fetchAreaInventory(box(-123, -120), null, signal)).rejects.toThrow(/smaller/)
    await expect(fetchAreaInventory(study, null, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
    expect(request).not.toHaveBeenCalled()
  })
})
