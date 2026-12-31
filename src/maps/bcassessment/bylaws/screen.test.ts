import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { albersToLngLat } from '@/lib/geo/bcAlbers'
import { area, toAlbers, type Shape } from '@/lib/geo/albersOverlay'
import { boundsOf, type CityFeature } from './cityLayers'
import { commercialServicingZone, measure } from './measure'
import { areaCutoffsDiffer, PARCEL_MAP, readParcelMapArea } from './parcelMap'
import { BIA_APPENDIX, scheduleJFeatures } from './publishedBoundaries'
import { assessScheduleK, readScheduleK, scheduleKSheet } from './scheduleK'
import { screenParcel } from './screen'
import { CITY_BOUNDARY, CITY_CADASTRE, historicalParcelLink, OVERLAYS, zoneProvision, ZONING_SOURCE } from './sources'
import { countLateralCandidates, UTILITY_SOURCES } from './utilityEvidence'

const point = ([x, y]: number[]) => albersToLngLat(x + 1_210_000, y + 994_000)

const rectangle = (west: number, east: number, props: Record<string, unknown> = {}): CityFeature => ({
  type: 'Feature',
  properties: props,
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [west, 0],
        [east, 0],
        [east, 30],
        [west, 30],
        [west, 0],
      ].map(point),
    ],
  },
})

const json = (...features: CityFeature[]) =>
  Response.json({
    type: 'FeatureCollection',
    features: features.map((item, id) => ({ ...item, properties: { ...item.properties, OBJECTID: id + 1 } })),
  })

afterEach(() => vi.unstubAllGlobals())

describe('parcel bylaw screen', () => {
  it('keeps City geometry, the assessment footprint and the cadastre label comparisons distinct', async () => {
    const source = (id: string) => OVERLAYS.find((layer) => layer.id === id)?.service
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const service = url.split('/query?')[0]
        if (service === CITY_BOUNDARY) return json(rectangle(-10, 100))
        if (service === CITY_CADASTRE) {
          expect(new URL(url).searchParams.get('where')).toBe("ParcelID = '028891830'")
          return json(rectangle(12, 40, { Zoning: 'C2' }))
        }
        if (service === PARCEL_MAP.service) {
          expect(new URL(url).searchParams.get('where')).toBe("PID = '028891830' AND PARCEL_STATUS = 'Active'")
          return Response.json({
            features: [{ attributes: { PID: '028891830', FEATURE_AREA_SQM: 3999.25, PLAN_NUMBER: 'EPP14218' } }],
          })
        }
        if (service === ZONING_SOURCE.service) {
          return json(rectangle(0, 10, { ZONECODE: 'C1' }), rectangle(10, 50, { ZONECODE: 'P3' }))
        }
        if (service === source('ocp-land-use')) return json(rectangle(0, 40, { Land_Use: 'Civic and Institutional' }))
        if (service === source('servicing')) return json(rectangle(0, 40, { Class: 'Downtown' }))
        if (service === source('flood')) return new Response(null, { status: 503 })
        if (service === UTILITY_SOURCES.water.url) return new Response(null, { status: 503 })
        return json()
      }),
    )
    const result = await screenParcel(
      { pid: '028-891-830', geometry: rectangle(0, 40).geometry },
      new AbortController().signal,
    )
    const overlay = (id: string) => result.overlays.find((row) => row.id === id)
    expect(result.outsideCity).toBe(false)
    expect(result.notes.join(' ')).toContain('different outline')
    expect(overlay('zoning')?.status).toBe('review')
    expect(result.cityZoning).toEqual({ attribute: ['C2'], mapped: ['P3'], records: 1 })
    expect(overlay('zoning')?.notes.join(' ')).toContain('City footprint · P3')
    expect(overlay('zoning')?.notes.join(' ')).toContain('Schedule A shows P3 and the cadastre zoning field lists C2')
    expect(overlay('servicing')?.notes.join(' ')).toContain('§ 7.1.2 mapped OCP matches')
    expect(overlay('servicing')?.notes.join(' ')).toContain('§ 7.1.3 mapped commercial zone matches · C1')
    expect(overlay('flood')).toMatchObject({ status: 'unavailable', squareMetres: null })
    expect(overlay('wildfire')).toMatchObject({ status: 'no-overlap', squareMetres: 0 })
    expect(result.cityFootprint).toBeTruthy()
    expect(result.utilityEvidence).toEqual({ footprint: 'city', water: null, sanitary: 0 })
    expect(result.parcelMapArea).toEqual({ status: 'found', squareMetres: 3999.25, plan: 'EPP14218' })
  })

  it('stops at the municipal boundary for an outside parcel', async () => {
    const fetch = vi.fn(async () => json())
    vi.stubGlobal('fetch', fetch)
    const result = await screenParcel({ pid: null, geometry: rectangle(0, 40).geometry }, new AbortController().signal)
    expect(result).toMatchObject({ outsideCity: true, overlays: [] })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('measures boundary contact and never double-counts two copies of a polygon', () => {
    const footprint = toAlbers(rectangle(0, 40).geometry)
    const feature = rectangle(10, 20, { ZONECODE: 'C1' })
    expect(measure(footprint, [rectangle(40, 50)]).contacts).toBe(true)
    const single = measure(footprint, [feature], 'ZONECODE')
    const duplicate = measure(footprint, [feature, feature], 'ZONECODE')
    expect(duplicate.squareMetres).toBeCloseTo(single.squareMetres)
    expect(duplicate.labels[0].squareMetres).toBeCloseTo(single.squareMetres)
    expect(commercialServicingZone('C1l')).toBe(true)
    expect(commercialServicingZone('C9')).toBe(false)
    expect(historicalParcelLink('028891830')?.bylaw.url).toMatch(/8389.*#page=3/i)
    expect(zoneProvision('P3')?.url).toMatch(/#page=188$/)
    expect(zoneProvision('C1l')?.url).toMatch(/#page=159$/)
  })

  it('matches a real RS4 parcel to the City Schedule K sheet', async () => {
    const published = new URL(
      '../../../../packages/legal-rules/spatial/prince-george-schedule-k.geojson.gz',
      import.meta.url,
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(readFileSync(published))),
    )
    const geometry: Shape = {
      type: 'Polygon',
      coordinates: [
        [
          [-122.7656808948, 53.9099065183],
          [-122.7656832655, 53.9102145346],
          [-122.7651547273, 53.9102152039],
          [-122.7656808948, 53.9099065183],
        ],
      ],
    }
    const parcel = toAlbers(geometry)
    const result = assessScheduleK(
      parcel,
      boundsOf(geometry),
      area(parcel),
      await readScheduleK(new AbortController().signal),
    )
    expect(result).toMatchObject({ coverage: 'full', overlap: 'mapped', pages: [241] })
    expect(result.squareMetres).toBeCloseTo(580, 0)
    expect(scheduleKSheet(result.pages[0]).url).toMatch(/#page=241$/)
  })

  it('dissolves duplicate fill and marks partial or missing map coverage', () => {
    const geometry = rectangle(0, 40).geometry
    const parcel = toAlbers(geometry)
    const assess = (features: Parameters<typeof assessScheduleK>[3]) =>
      assessScheduleK(parcel, boundsOf(geometry), area(parcel), features)
    const fill = rectangle(10, 20)
    const pending = assess([
      { ...rectangle(0, 25), properties: { page: 241, kind: 'neatline' } },
      { ...fill, properties: { page: 241, kind: 'eligible' } },
      { ...fill, properties: { page: 242, kind: 'eligible' } },
    ])
    expect(pending).toMatchObject({ coverage: 'partial', overlap: 'mapped', pages: [241, 242] })
    expect(pending.squareMetres).toBeCloseTo(300)
    expect(assess([])).toMatchObject({ coverage: 'outside', overlap: 'none', squareMetres: 0 })
  })

  it('requires a lateral endpoint inside the inset and its other endpoint outside', () => {
    const line = (...path: number[][]): GeoJSON.LineString => ({ type: 'LineString', coordinates: path.map(point) })
    const inward = line([-10, 10], [8, 10])
    const outward = line([10, 20], [50, 20])
    const through = line([-10, 10], [50, 10])
    const edge = line([-10, 0], [40, 0])
    const inside = line([5, 5], [8, 8])
    const short = line([-10, 10], [0.5, 10])
    const multi: GeoJSON.MultiLineString = {
      type: 'MultiLineString',
      coordinates: [inward.coordinates, outward.coordinates],
    }
    expect(
      countLateralCandidates(toAlbers(rectangle(0, 40).geometry), [
        inward,
        outward,
        through,
        edge,
        inside,
        short,
        multi,
      ]),
    ).toBe(3)
  })

  it('keeps missing and duplicate active ParcelMap matches distinct and compares all exact size cutoffs', async () => {
    const fetch = vi.fn()
    const signal = new AbortController().signal
    vi.stubGlobal('fetch', fetch)
    fetch.mockResolvedValueOnce(Response.json({ features: [] }))
    expect(await readParcelMapArea('013451600', signal)).toEqual({ status: 'no-match' })
    fetch.mockResolvedValueOnce(Response.json({ features: [{}, {}] }))
    expect(await readParcelMapArea('013451600', signal)).toEqual({ status: 'ambiguous' })
    fetch.mockResolvedValueOnce(
      Response.json({ features: [{ attributes: { PID: '123456789', FEATURE_AREA_SQM: 299 } }] }),
    )
    expect(await readParcelMapArea('013451600', signal)).toEqual({ status: 'unavailable' })
    expect(areaCutoffsDiffer(280, 280.01)).toBe(true)
    expect(areaCutoffsDiffer(280.99, 281)).toBe(true)
    expect(areaCutoffsDiffer(4049.99, 4050)).toBe(true)
    expect(areaCutoffsDiffer(4050, 4050.01)).toBe(true)
    expect(areaCutoffsDiffer(3999.99, 4000)).toBe(true)
    expect(areaCutoffsDiffer(281.01, 3999.99)).toBe(false)
    expect(areaCutoffsDiffer(4000, 4049.99)).toBe(false)
  })

  it('measures the published Schedule J tiers without counting the inner tier twice', () => {
    const footprint: Shape = {
      type: 'Polygon',
      coordinates: [
        [
          [-122.7, 53.85],
          [-122.95, 53.85],
          [-122.95, 53.96],
          [-122.7, 53.96],
          [-122.7, 53.85],
        ],
      ],
    }
    const result = measure(toAlbers(footprint), scheduleJFeatures, 'tier')
    expect(result.labels.map(({ name }) => name)).toEqual(['200–400 m tier', '0–200 m tier'])
    expect(Math.abs(result.squareMetres - 501516)).toBeLessThan(20)
    expect(BIA_APPENDIX.features[0].properties).toMatchObject({ margin_m: 6, holdout_max_m: 4.14 })
  })
})
