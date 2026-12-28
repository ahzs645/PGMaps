import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { featuresFor } from '@/lib/mapApps/places'
import { resultTable, tableSelection } from '@/lib/mapApps/resultTable'
import { timelineSpan, TO_DATE } from '@/lib/mapApps/mapTimelines'
import { aggregateIcbcCrashFeatures, icbcWeightStops, icbcParams, getIcbcMarkerSize } from '@/maps/pgdata/icbcData'
import type { WarsCrashProperties } from '@/maps/pgdata/warsData'
import { DEFAULT_WARS_HEATMAP, warsDensity } from '@/maps/pgdata/warsDensity'
import {
  allWildlife,
  applyCollisionWeights,
  icbcView,
  readIcbc,
  readCrashTypes,
  warsOptions,
  warsView,
} from '../src/maps/collisions'
import { reader } from '../src/maps/source'
import { readDataset } from '../src/maps/datasets'

afterEach(() => vi.unstubAllGlobals())
const signal = new AbortController().signal
const point = (properties: Record<string, unknown>) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [-123, 54] },
  properties,
})
function serve(manifest: object, features: ReturnType<typeof point>[]) {
  const fetch = vi.fn(async (url: string) =>
    Response.json(url.endsWith('manifest.json') ? manifest : { type: 'FeatureCollection', features }),
  )
  vi.stubGlobal('fetch', fetch)
  return fetch
}
const span = (year: number, size: number) => timelineSpan('year', year + '-06-01', size)

describe('ICBC locations', () => {
  it('shares the same point and density defaults as the web', () => {
    const params = new URLSearchParams('tab=icbc')
    icbcParams(params, 'cyclist_crashes', true, false)
    expect(params.toString()).toBe('tab=icbc&icbcDataset=cyclist_crashes&icbcPoints=1&icbcHeatmap=0')
    icbcParams(params, null, false, true)
    expect(params.toString()).toBe('tab=icbc')
  })
  it('reads only the requested source, sums by location, and keeps table cells numeric', async () => {
    const fetch = serve(
      {
        yearStart: 2020,
        yearEnd: 2024,
        datasets: [
          { id: 'all_crashes', geojson: '/data/icbc/all.geojson' },
          { id: 'cyclist_crashes', geojson: '/data/icbc/bike.geojson' },
        ],
      },
      [
        point({ dataset: 'all_crashes', location: 'A', year: 2020, crashCount: 3 }),
        point({ dataset: 'all_crashes', location: 'A', year: 2023, crashCount: 10 }),
        point({ dataset: 'all_crashes', location: 'B', year: 2024, crashCount: 2 }),
      ],
    )
    const { icbc, places } = await readDataset('icbc', signal)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(places.map((p) => p.facts?.icbc?.count)).toEqual([13, 2])
    const table = resultTable(places, places)
    const index = table.columns.findIndex((c) => c.id === 'crashCount')
    expect(table.columns[index].numeric).toBe(true)
    expect(tableSelection(table, '', '', { index, direction: 'asc' }).map((row) => row.cells[index])).toEqual([2, 13])
    const data = featuresFor(places)
    applyCollisionWeights(data, places)
    expect(data.features.map((f) => f.properties?.weight)).toEqual([13, 2])
    expect(data.features[0].properties?.locationRadius).toBe(getIcbcMarkerSize(13, 13) / 2)
    expect(icbcView(icbc!, span(2024, 2)).annual.get('2023')).toBe(10)
    // A window ends at its year.
    expect(icbcView(icbc!, span(2024, 2)).crashes).toBe(12)
    expect(icbcView(icbc!, span(2023, 2)).crashes).toBe(10)
    expect(icbcView(icbc!, span(2023, TO_DATE)).crashes).toBe(13)
    expect(icbcView(icbc!, span(2023, TO_DATE)).note).toContain('2020–2023')
    expect(icbcView(icbc!, span(2020, 1)).crashes).toBe(3)
    expect(icbcView(icbc!, span(2021, 1)).places).toHaveLength(0)
    expect(icbcWeightStops(1)).toEqual([1, 0.15, 2, 1])
    await readIcbc(reader(signal), icbc!.manifest, icbc!.manifest.datasets[1])
    expect(fetch.mock.calls[2][0]).toMatch(/bike.geojson$/)
  })
})
describe('WARS season and species filters', () => {
  it('keeps full seasonal and annual context and weights density by animal quantity', async () => {
    const row = (species: string, accidentDate: string, quantity: number) =>
      point({ species, accidentDate, year: Number(accidentDate.slice(0, 4)), quantity })
    serve({ geojson: '/data/wars/rows.geojson', generatedAt: '2026-04-01', sourceCitation: 'WARS' }, [
      row('Moose', '2000-01-01', 2),
      row('Moose', '2020-01-01', 4),
      row('Moose', '2020-02-01', 1),
      row('Deer', '2020-01-01', 3),
    ])
    const { places, note } = await readDataset('wars', signal)
    expect(note).toContain('WARS')
    expect(warsOptions(places)).toEqual({
      species: [
        ['Moose', 3],
        ['Deer', 1],
      ],
      years: [2020, 2000],
    })
    const selected = warsView(places, { species: 'Moose', year: 'recent', months: [0] }, 2020)
    expect(selected.filtered).toHaveLength(1)
    expect(selected.animals).toBe(4)
    expect(selected.monthly.slice(0, 3)).toEqual([1, 1, 0])
    expect(selected.annual).toEqual([
      { year: 2000, count: 1 },
      { year: 2020, count: 1 },
    ])
    const data = featuresFor(selected.filtered)
    applyCollisionWeights(data, selected.filtered)
    expect(data.features[0].properties?.weight).toBe(4)
    expect(warsView(places, { ...allWildlife, months: [0, 1] }, 2020, span(2020, 1)).animals).toBe(8)
    // The open timeline stands in for the chosen years.
    expect(warsView(places, { ...allWildlife, year: 'recent' }, 2020, span(2000, 1)).animals).toBe(2)
    expect(warsDensity({ ...DEFAULT_WARS_HEATMAP, scale: 'fixed' }).opacity).toBe(0.65)
  })
})

// Optional cross-check against the local, scraper-managed snapshots.
it.skipIf(process.env.PGMAPS_COLLISION_SNAPSHOTS !== '1')(
  'matches all ICBC and WARS source totals',
  async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      const path = new URL(url).pathname
      return new Response(new Uint8Array(readFileSync('../../public' + path.slice(path.indexOf('/data/')))))
    })
    const { icbc } = await readDataset('icbc', signal)
    const { manifest } = icbc!
    const types = await readCrashTypes(reader(signal), manifest)
    const typed = icbcView(icbc!, undefined, types)
    const markers = featuresFor(typed.places)
    applyCollisionWeights(markers, typed.places)
    expect(markers.features).toHaveLength(typed.places.length)
    expect(markers.features.reduce((n, f) => n + Number(f.properties?.weight ?? 0), 0)).toBe(typed.crashes)
    expect(markers.features.some((f) => Number(f.properties?.cyclist_crashes) > 0)).toBe(true)
    for (const source of types) {
      for (const period of [undefined, span(manifest.yearEnd!, 1)]) {
        const sum = icbcView(icbc!, period, types).places.reduce(
          (n, p) => n + (p.facts?.icbc?.byType?.[source.dataset.id] ?? 0),
          0,
        )
        expect(sum).toBe(icbcView(source, period).crashes)
      }
    }
    for (const dataset of manifest.datasets) {
      const data = await readIcbc(reader(signal), manifest, dataset)
      const view = icbcView(data)
      expect(data.features).toHaveLength(dataset.geocodedRows)
      expect(view.crashes).toBe(data.features.reduce((n, f) => n + f.properties.crashCount, 0))
      console.log(dataset.id, view.crashes, 'crashes at', view.places.length, 'locations')
      for (let year = manifest.yearStart!; year <= manifest.yearEnd!; year++) {
        const expected = aggregateIcbcCrashFeatures(data.features, span(year, 1))
        expect(icbcView(data, span(year, 1)).places.map((p) => p.facts?.icbc?.count)).toEqual(
          expected.map((f) => f.properties.crashCount),
        )
      }
    }
    const { places } = await readDataset('wars', signal)
    const wars = JSON.parse(readFileSync('../../public/data/wars/manifest.json', 'utf8'))
    const all = warsView(places, allWildlife, wars.yearEnd)
    expect(all.animals).toBe(wars.totalQuantity)
    expect(all.filtered).toHaveLength(wars.rows)
    expect(all.monthly.reduce((n, x) => n + x, 0)).toBe(wars.rows)
    const rows: GeoJSON.FeatureCollection<GeoJSON.Point, WarsCrashProperties> = JSON.parse(
      gunzipSync(readFileSync('../../public' + wars.geojson)).toString(),
    )
    for (const { name, count } of wars.species) {
      const selected = warsView(places, { ...allWildlife, species: name }, wars.yearEnd)
      // Manifest totals count animals. A report can cover more than one.
      expect(selected.animals).toBe(count)
      expect(selected.filtered).toHaveLength(rows.features.filter((f) => f.properties?.species === name).length)
      const spring = warsView(places, { year: 'recent', species: name, months: [2, 3, 4] }, wars.yearEnd)
      expect(spring.filtered.length).toBe(
        rows.features.filter(
          (f) =>
            f.properties?.species === name &&
            f.properties?.year >= wars.yearEnd - 9 &&
            /-(03|04|05)-/.test(f.properties.accidentDate),
        ).length,
      )
    }
    console.log(wars.species.length, 'species', all.animals, 'animals', all.filtered.length, 'reports')
  },
  25000,
)
