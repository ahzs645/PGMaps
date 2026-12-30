import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { featureFilter, validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import { annual, ignition, route, sitesFor, type Data, type Fire } from '../model'
import {
  locatorOpacity,
  locatorSource,
  locatorZoom,
  perimeterFilter,
  perimeterSource,
  perimeterSeries,
  perimeterSites,
  perimeterPaint,
  sameFire,
  type Perimeter,
} from './history'
import { activeReports, activeSites, asOf } from './current'
import { includeSmaller, reportedSize, reportSites, seasonReports, seasonTotals, type FireSeason } from './reports'
import { settledValue, settled, testRegistry } from '@/lib/state/testing'
import { lastRead } from '@/lib/state/results'
import { statusAtom, noStatusAtom, registerAtom, noRegisterAtom } from '../state/registers'
import snapshot from './season.json'

const perimeters: Perimeter[] = JSON.parse(readFileSync(new URL('./perimeters.json', import.meta.url), 'utf8'))
const small: Perimeter[] = JSON.parse(readFileSync(new URL('./small-outlines.json', import.meta.url), 'utf8'))
const more: Fire[] = JSON.parse(readFileSync(new URL('./small-incidents.json', import.meta.url), 'utf8'))
const season: FireSeason = JSON.parse(readFileSync(new URL('./reports-2026.json', import.meta.url), 'utf8'))
const data: Data = {
  fires: JSON.parse(readFileSync(new URL('../fires.json', import.meta.url), 'utf8')),
  mines: null,
  solar: null,
  harvest: null,
  energy: null,
}
const year = (params: string) => route(new URLSearchParams('view=forests&mode=fires&' + params))

describe('BC wildfire records', () => {
  it('keeps the 100 ha default, explicit inclusive and strict filters, and the all-size season independent', () => {
    expect(year('year=2023')).toMatchObject({ fireSize: '100', fireView: 'incidents' })
    expect(year('minHa=10')).toMatchObject({ fireSize: '10' })
    expect(year('minHa=over10&fire=perimeters')).toMatchObject({ fireSize: 'over10' })
    expect(year('minHa=1')).toMatchObject({ fireSize: '100' })
    expect(year('minHa=10&fire=current')).toMatchObject({ fireSize: '100', fireView: 'current' })
    expect(year('fire=season&minHa=over10&year=1958')).toMatchObject({
      year: 2026,
      from: 2026,
      to: 2026,
      fireView: 'season',
      fireSize: '100',
    })
    expect(route(new URLSearchParams('view=energy&fire=season')).fireView).toBe('incidents')
  })
  it('keeps the original band on failure and counts the exact 10 ha boundary once', () => {
    expect(includeSmaller(data.fires, null, '10', (row) => row[6])).toBe(data.fires)
    expect(includeSmaller(null, more, '10', (row) => row[6])).toBeNull()
    expect(includeSmaller(data.fires, more, '100', (row) => row[6])).toBe(data.fires)
    expect(more.every((r) => r[6] >= 10 && r[6] < 100 && r[0] >= 1950 && r[0] <= 2025)).toBe(true)
    expect(small.every((r) => r[4] >= 10 && r[4] < 100 && r[0] >= 1917 && r[0] <= 2025)).toBe(true)
    for (const size of ['10', 'over10'] as const) {
      const inclusive = size === '10'
      const fires = includeSmaller(data.fires, more, size, (row) => row[6])!
      const outlines = includeSmaller(perimeters, small, size, (row) => row[4])!
      expect(fires).toHaveLength(inclusive ? 12361 : 12007)
      expect(new Set(fires.map((r) => r[0] + '-' + r[1])).size).toBe(fires.length)
      expect(outlines).toHaveLength(inclusive ? 18517 : 18477)
      expect(new Set(outlines.map((r) => r[1])).size).toBe(outlines.length)
      expect(sitesFor({ ...data, fires }, 'fires', 2023, 0, 0)).toHaveLength(inclusive ? 409 : 401)
      expect(annual({ ...data, fires }, 'fires', 2023, 2023)[0].primary).toBeCloseTo(
        inclusive ? 2895115.99 : 2895035.99,
      )
      expect(perimeterSites(outlines, 2023)).toHaveLength(inclusive ? 402 : 398)
      expect(perimeterSeries(outlines, 2023, 2023, [])[0].primary).toBeCloseTo(inclusive ? 3854812 : 3854772)
      expect(perimeterSeries(outlines, 1918, 1918, [])[0].primary).toBeCloseTo(221.5)
      const filter = featureFilter(perimeterPaint(2023, [], false, !inclusive).filter as never, 'layers[0].filter')
      const accepts = (area: number) =>
        filter.filter({ zoom: 5 }, { type: 3, properties: { year: 2023, area } } as never)
      expect(accepts(10)).toBe(inclusive)
      expect(accepts(10.1)).toBe(true)
    }
  })
  it('matches within the fire year and preserves mismatches and repeated outline numbers', () => {
    expect(sameFire(2023, 'G90288', data.fires, null)).toEqual([{ id: 'G90288', area: 290073.32 }])
    expect(sameFire(2023, 'G90288', null, perimeters)).toMatchObject([{ area: 768915 }])
    expect(sameFire(1950, 'G00155', null, perimeters)).toHaveLength(2)
    expect(sameFire(1919, 'G90288', null, perimeters)).toEqual([])
    expect(ignition('2022-05-31', 2022, '2022-05-29')).toMatch(/check source date/)
    expect(ignition('2025-11-30', 2026)).toBe('2025-11-30')
  })
  it('keeps the historical registers independent, including early gaps and overlapping sources', () => {
    expect(year('year=1917')).toMatchObject({ from: 1950, to: 2025, year: 2023, fireView: 'incidents' })
    expect(year('fire=perimeters&year=1917')).toMatchObject({ from: 1917, to: 2025, year: 1917 })
    expect(year('fire=current')).toMatchObject({ fireView: 'current' })
    expect(route(new URLSearchParams('view=energy&fire=current')).fireView).toBe('incidents')
    expect(data.fires).toHaveLength(4481)
    expect(sitesFor(data, 'fires', 2023, 0, 0)).toHaveLength(252)
    expect(annual(data, 'fires', 2023, 2023)[0].primary).toBeCloseTo(2890145.08)
    expect(perimeterSites(perimeters, 2023)).toHaveLength(248)
    expect(perimeterSeries(perimeters, 2023, 2023, [])[0].primary).toBeCloseTo(3849940.6)
    expect(perimeterSeries(perimeters, 1917, 1918, []).map((row) => row.primary)).toEqual([368.7, null])
    expect(perimeterSeries(perimeters, 1917, 1917, ['Person'])[0].primary).toBeNull()
    expect(perimeterSites(perimeters, 1950).filter((row) => row.name === 'G00155')).toHaveLength(2)
  })
  it('decodes closed polygons in BC and preserves distinct record identity', () => {
    const source = perimeterSource([...perimeters, ...small])
    expect(perimeters).toHaveLength(8585)
    expect(source.features).toHaveLength(18517)
    expect(new Set(source.features.map((f) => f.properties?.id)).size).toBe(18517)
    expect(perimeters.filter((row) => row[0] >= 1950)).toHaveLength(4399)
    expect(perimeters.every((row) => row[4] >= 100 && row[0] >= 1917 && row[0] <= 2025)).toBe(true)
    expect(
      source.features.every(
        (f) =>
          f.geometry.coordinates.length &&
          f.geometry.coordinates.every(
            (polygon) =>
              polygon.length &&
              polygon.every(
                (ring) =>
                  ring.length >= 4 &&
                  ring[0][0] === ring[ring.length - 1][0] &&
                  ring[0][1] === ring[ring.length - 1][1] &&
                  ring.every(([x, y]) => x > -141 && x < -110 && y > 47 && y < 61),
              ),
          ),
      ),
    ).toBe(true)
    expect(perimeterSites(perimeters, 2023).map((row) => row.id)).toContain('3524160')
  })
  it('locates small perimeters once each for the selected year, threshold and cause', () => {
    const data = locatorSource(small)
    expect(data.features).toHaveLength(9932)
    expect(new Set(data.features.map((row) => row.properties?.id)).size).toBe(9932)
    expect(
      data.features.every(
        ({ geometry }, i) =>
          geometry.type === 'Point' &&
          geometry.coordinates[0] === small[i][5] &&
          geometry.coordinates[1] === small[i][6],
      ),
    ).toBe(true)
    const visible = (year: number, omitted: string[] = [], strict = false) => {
      const test = featureFilter(perimeterFilter(year, omitted, false, strict) as never, 'layers[0].filter')
      return data.features.filter(({ properties }) => test.filter({ zoom: 4 }, { type: 1, properties } as never))
    }
    expect(visible(2023)).toHaveLength(154)
    expect(visible(2023, [], true)).toHaveLength(150)
    expect(visible(2023, ['Lightning'])).toHaveLength(46)
    expect(visible(2017)).toHaveLength(82)
    expect(visible(1917)).toHaveLength(0)
    const row = perimeterSites(small, 2023).find((r) => r.id === '3523890')
    expect(row).toMatchObject({ name: 'C11458', value: 27.9 })
    expect(row?.details).toContainEqual(['Location', 'Ring marks location only'])
    expect(locatorZoom).toBe(8)
    expect(
      validateStyleMin({
        version: 8,
        sources: { p: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } },
        layers: [
          {
            id: 'locate',
            type: 'circle',
            source: 'p',
            maxzoom: locatorZoom,
            filter: perimeterFilter(2023, ['Person'], false, true),
            paint: {
              'circle-opacity': 0,
              'circle-stroke-opacity': locatorOpacity,
              'circle-stroke-color': ['get', 'tint'],
            },
          },
        ],
      } as never),
    ).toEqual([])
  })
  it('keeps a strict calendar and cause filter on the stable MapLibre source', () => {
    const paint = perimeterPaint(2023, ['Lightning'], true)
    expect(
      validateStyleMin({
        version: 8,
        sources: { p: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } },
        layers: [
          {
            id: 'fill',
            type: 'fill',
            source: 'p',
            filter: paint.filter,
            paint: { 'fill-color': paint.fillColor, 'fill-opacity': paint.fillOpacity },
          },
          {
            id: 'outline',
            type: 'line',
            source: 'p',
            filter: paint.filter,
            paint: { 'line-width': paint.lineWidth, 'line-color': paint.lineColor },
          },
        ],
      } as never),
    ).toEqual([])
    const accepts = (year: number, cause: string, previous: boolean) =>
      featureFilter(perimeterPaint(2023, ['Lightning'], previous).filter as never, 'layers[0].filter').filter(
        { zoom: 6 },
        { type: 3, properties: { year, cause } } as never,
      )
    expect(accepts(2023, 'Person', true)).toBe(true)
    expect(accepts(2023, 'Lightning', true)).toBe(false)
    expect(accepts(2018, 'Unknown', true)).toBe(true)
    expect(accepts(2018, 'Unknown', false)).toBe(false)
    expect(accepts(2017, 'Person', true)).toBe(false)
    expect(accepts(2024, 'Person', true)).toBe(false)
  })
})

const at = new Date('2026-12-29T19:45:00Z')
const feature = (code: string, size: number | null, located = true) => ({
  type: 'Feature',
  geometry: located ? { type: 'Point', coordinates: [-122.7, 53.9] } : null,
  properties: {
    FIRE_NUMBER: code,
    FIRE_YEAR: 2026,
    FIRE_TYPE: 'Fire',
    FIRE_STATUS: 'Under Control',
    CURRENT_SIZE: size,
  },
})
const collection = {
  type: 'FeatureCollection',
  features: [feature('A', null), feature('B', 0), feature('C', 110, false)],
}

describe('BCWS status', () => {
  it('sums reported all-size incident values separately from the open-only fallback', () => {
    const reports = seasonReports(season)
    expect(season.asOf).toBe(snapshot.asOf)
    expect(season.year).toBe(2026)
    expect(new Set(reports.map((r) => r.code)).size).toBe(1482)
    const total = seasonTotals(reports, [])
    expect(total).toMatchObject({ count: 1482, open: 4, missing: 0, unlocated: 0, small: 1347 })
    expect(total.heading).toBe('1,482 fires · 477,829 ha reported')
    expect(total.sum).toBeCloseTo(477829.04)
    expect(seasonTotals(reports, ['Out']).sum).toBeCloseTo(165954.04)
    expect(seasonTotals(reports, ['Under Control']).count).toBe(1478)
    expect(seasonTotals(reports, ['Under Control', 'Out']).sum).toBeNull()
    expect(reports.filter((r) => r.status !== 'Out').map((r) => r.code)).toEqual(snapshot.active.map((r) => r.code))
    const sites = reportSites(reports, 'Snapshot')
    expect(sites).toHaveLength(1482)
    expect(sites[0]).toMatchObject({ name: 'Pear Lake', group: 'Under Control', id: '2026-C40983' })
    expect(sites.find((r) => r.id === '2026-G10971')?.reading).toBe('0.001 ha')
    expect(sites.find((r) => r.id === '2026-C30602')?.details).toContainEqual([
      'Ignition',
      expect.stringContaining('check source date'),
    ])
  })
  it('distinguishes zero, unavailable, small measurements and reports without a usable location', () => {
    const active = activeReports(collection, at).active
    expect(reportedSize(null)).toBe('Area unavailable')
    expect(reportedSize(0)).toBe('0 ha')
    expect(reportedSize(0.0001)).toBe('<0.001 ha')
    expect(seasonTotals(active, [])).toMatchObject({ count: 3, sum: 110, missing: 1, unlocated: 1 })
    expect(seasonTotals([active[0]], [])).toMatchObject({ sum: null, heading: '1 fire · Area unavailable' })
    expect(seasonTotals([active[1]], [])).toMatchObject({ sum: 0, missing: 0 })
  })
  it('dates the saved register and separates it from a fresh reading', () => {
    expect(snapshot.count).toBe(1482)
    expect(snapshot.active).toHaveLength(4)
    expect(snapshot.active.every((r) => r.status === 'Under Control' && r.year === 2026)).toBe(true)
    expect(asOf(snapshot)).toMatch(/^Snapshot /)
    const feed = activeReports(collection, at)
    expect(asOf(feed)).toMatch(/^Checked /)
    expect(feed.active).toHaveLength(3)
    const rows = activeSites(feed)
    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r.id === '2026-A')?.reading).toBe('Area unavailable')
    expect(rows.find((r) => r.id === '2026-B')?.reading).toBe('0 ha')
  })
  it('rejects a service error or incomplete or duplicated records without claiming the season is empty', () => {
    for (const result of [
      { error: { message: 'Bad query' } },
      { ...collection, exceededTransferLimit: true },
      { ...collection, properties: { exceededTransferLimit: true } },
      { ...collection, features: Array(1000).fill(collection.features[0]) },
      { ...collection, features: [collection.features[0], collection.features[0]] },
      { ...collection, features: [{ properties: {} }] },
    ])
      expect(() => activeReports(result, at)).toThrow()
    expect(activeReports({ type: 'FeatureCollection', features: [] }, at).active).toEqual([])
  })
  it('makes one bounded request for open fires, independent of map bounds and historical year', async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(collection)))
    const registry = testRegistry({ fetch, now: at.getTime() })
    try {
      registry.get(noStatusAtom)
      expect(fetch).not.toHaveBeenCalled()
      const current = await settledValue(registry, statusAtom)
      expect(current.asOf).toBe(at.toISOString())
      expect(current.active).toHaveLength(3)
      expect(fetch).toHaveBeenCalledOnce()
      const [url, options] = fetch.mock.calls[0]
      expect(options?.signal).toBeDefined()
      expect(options?.credentials).toBe('omit')
      const params = new URL(url).searchParams
      expect(params.get('where')).toBe("FIRE_STATUS <> 'Out' AND FIRE_TYPE = 'Fire'")
      expect(params.get('resultRecordCount')).toBe('1000')
      expect(params.has('geometry')).toBe(false)
      fetch.mockRejectedValueOnce(new Error('No response'))
      registry.refresh(statusAtom)
      const last = lastRead(await settled(registry, statusAtom))
      expect(last.error).toContain('No response')
      expect(last.data).toEqual(current)
    } finally {
      registry.dispose()
    }
  })
  it('only reads the requested registers once per explorer', async () => {
    const urls: string[] = []
    const registry = testRegistry({
      dataFiles: {
        json: async <T>(url: string) => {
          urls.push(url)
          return [url] as T
        },
      },
    })
    try {
      registry.get(noRegisterAtom)
      expect(urls).toEqual([])
      for (const url of ['areas', 'stations', 'areas']) {
        expect(await settledValue(registry, registerAtom(url))).toEqual([url])
      }
      expect(urls).toEqual(['areas', 'stations'])
    } finally {
      registry.dispose()
    }
  })
})
