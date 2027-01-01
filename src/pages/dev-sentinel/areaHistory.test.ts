import { afterEach, describe, expect, it, vi } from 'vitest'
import proj4 from 'proj4'
import { BC_ALBERS } from '@/lib/geo/projectedCrs'
import { rectangle } from '../dev-avast/geometry'
import { areaHa, lookupAreaHistory } from './areaHistory'

const signal = new AbortController().signal
const albers = proj4('EPSG:4326', BC_ALBERS)
const x = 1243500,
  y = 966100
const ring = (left: number, bottom: number, right: number, top: number) =>
  rectangle(x + left, y + bottom, x + right, y + top)[0]

const selection: GeoJSON.Polygon = {
  type: 'Polygon',
  coordinates: [ring(0, 0, 100, 100).map((p) => albers.inverse(p))],
}
function record(properties: Record<string, unknown>, ...rings: number[][][]) {
  return { properties, geometry: { type: 'Polygon', coordinates: rings } }
}
const response = (features: unknown[], numberMatched = features.length) =>
  Response.json({ features, numberMatched, crs: { properties: { name: 'urn:ogc:def:crs:EPSG::3005' } } })
function stub(fire: Response, harvest: Response) {
  const fetch = vi.fn().mockResolvedValueOnce(fire).mockResolvedValueOnce(harvest)
  vi.stubGlobal('fetch', fetch)
  return fetch
}
afterEach(() => vi.unstubAllGlobals())

describe('DataBC polygon history', () => {
  it('clips per-event map shapes and dissolves successive events within each source', async () => {
    const fetch = stub(
      response([
        record({ OBJECTID: 1, FIRE_LABEL: '1980-F1', FIRE_YEAR: 1980 }, ring(-20, -20, 60, 120)),
        record({ OBJECTID: 2, FIRE_LABEL: '2023-F2', FIRE_YEAR: 2023 }, ring(40, -20, 120, 120)),
        record({ OBJECTID: 3, FIRE_YEAR: 2024 }, ring(120, 120, 130, 130)),
      ]),
      response([
        record(
          {
            OBJECTID: 4,
            VCCB_SYSID: 123,
            DATA_SOURCE: 'RESULTS',
            HARVEST_START_DATE: '2021-09-06Z',
            HARVEST_END_DATE: '2023-04-01Z',
            HARVEST_MID_YEAR_CALENDAR: 2022,
          },
          ring(0, 0, 50, 100),
        ),
      ]),
    )
    const { areaHa: ha, fire, harvest } = await lookupAreaHistory(selection, signal)
    expect(ha).toBeCloseTo(1, 6)
    expect(fire.latestYear).toBe(2023)
    expect(fire.events.map((e) => e.id)).toEqual(['2023-F2', '1980-F1'])
    expect(fire.events[0].affectedHa).toBeCloseTo(0.6, 6)
    expect(areaHa(fire.events[0].geometry)).toBeCloseTo(0.6, 6)
    expect(fire.share).toBeCloseTo(1, 6)
    expect(harvest.share).toBeCloseTo(0.5, 6)
    expect(harvest.events[0]).toMatchObject({
      id: '123',
      year: 2022,
      basis: 'Harvest midpoint',
      source: 'RESULTS',
      startYear: 2021,
      endYear: 2023,
    })
    expect(fetch).toHaveBeenCalledTimes(2)
    for (const [url, options] of fetch.mock.calls) {
      const params = new URL(url).searchParams
      expect(params.get('propertyName')).toContain('SHAPE')
      expect(params.get('srsName')).toBe('EPSG:3005')
      expect(params.get('CQL_FILTER')).toMatch(/^BBOX\(SHAPE,1243\d{3},966\d{3},1243\d{3},966\d{3},'EPSG:3005'\)$/)
      expect(options.cache).toBe('no-store')
    }
  })

  it('preserves holes, avoids double counting overlapping selection parts, and leaves unknown years undated', async () => {
    const hole = ring(25, 25, 75, 75)
    const polygon = [selection.coordinates[0], hole.map((p) => albers.inverse(p))]
    const geometry: GeoJSON.MultiPolygon = { type: 'MultiPolygon', coordinates: [polygon, polygon] }
    stub(
      response([record({ OBJECTID: 1, FIRE_YEAR: 2024 }, ring(30, 30, 60, 60))]),
      response(
        [
          record({ OBJECTID: 2, HARVEST_START_YEAR_CALENDAR: 2019 }, ring(-1, -1, 101, 101), ring(5, 5, 15, 15)),
          record({ OBJECTID: 3 }, ring(1, 1, 5, 5)),
        ],
        4,
      ),
    )
    const result = await lookupAreaHistory(geometry, signal)
    expect(result.areaHa).toBeCloseTo(0.75, 6)
    expect(result.fire).toMatchObject({ events: [], latestYear: null, error: null, truncated: false, share: 0 })
    expect(result.harvest.truncated).toBe(true)
    expect(result.harvest.affectedHa).toBeCloseTo(0.74, 6)
    expect(result.harvest.events[0]).toMatchObject({ basis: 'Harvest start', year: 2019, endYear: null })
    expect(result.harvest.events[1].year).toBeNull()
  })

  it.each([
    new Response(null, { status: 503 }),
    Response.json({ error: 'unavailable' }),
    response([{}]),
    Response.json({ features: [], crs: { properties: { name: 'EPSG:4326' } } }),
  ])('keeps layer failures distinct from an empty match', async (failed) => {
    stub(failed, response([]))
    const { fire, harvest } = await lookupAreaHistory(selection, signal)
    expect(fire.error).toBeTruthy()
    expect(harvest).toMatchObject({ events: [], error: null, truncated: false })
  })

  it('rejects invalid geometry and skips oversized or cancelled lookups', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    expect(() => areaHa({ type: 'Polygon', coordinates: [] })).toThrow(RangeError)
    const result = await lookupAreaHistory({ type: 'Polygon', coordinates: rectangle(-124, 53, -122, 54) }, signal)
    expect(result.harvest.error).toMatch(/50 km/)
    await expect(lookupAreaHistory(selection, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetch).not.toHaveBeenCalled()
  })
})
