import { gzipSync, strToU8 } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import { explorerLayers } from '@/lib/mapApps/explorer'
import { EXPLORER_DATASETS } from '@/maps/explorer/constants'
import { CELL_SITES_URL } from '@/maps/networks/cellSites'
import { CRTC_WIRELESS_COVERAGE_GEOJSON_URL } from '@/maps/networks/wirelessCoverage'
import { readDataset } from '../src/maps/datasets'
import { withBase } from '../src/maps/source'
import {
  downloadableExplorer,
  explorerHeat,
  explorerInRange,
  explorerOptions,
  explorerWebLink,
  readExplorerLayer,
  readWirelessCoverage,
  validRange,
} from '../src/maps/mapExtras'

afterEach(() => vi.unstubAllGlobals())

const initial = Object.values(explorerLayers).map((o) => o.layer)
const range = { from: '2024-03-01', to: '2024-03-31' }
const signal = new AbortController().signal

it('offers every web dataset once and matches all point palettes', () => {
  const choices = [...Object.keys(explorerLayers), ...explorerOptions.map((o) => o.id)]
  expect(choices.sort()).toEqual(EXPLORER_DATASETS.map((o) => o.id).sort())
  expect(choices.length).toBe(16)
  expect([...initial, ...explorerOptions.map((o) => o.label)].filter((layer) => !!explorerHeat(layer))).toHaveLength(7)
})

it('filters dated reports and includes the whole end date without changing static layers', () => {
  expect(validRange(range)).toBe(true)
  expect(validRange({ ...range, to: '2024-04-31' })).toBe(false)
  expect(validRange({ ...range, to: '2024-02-28' })).toBe(false)
  const crime = { title: 'Incident', detail: [], layer: 'Property Crime', facts: { day: range.from } }
  const animal = { ...crime, layer: 'Wildlife Accidents', facts: { day: '2024-03-31T23:59:59Z' } }
  const out = { ...crime, facts: { day: '2024-04-01' } }
  const park = { title: 'Park', detail: [], layer: 'Parks' }
  const food = {
    ...park,
    layer: 'Food',
    facts: { inspections: [{ date: range.to, critical: 0, other: 0, rating: 'Low', findings: [] }] },
  }
  const rows = [crime, animal, out, park, food]
  expect(explorerInRange(rows, range)).toEqual([crime, animal, park, food])
  expect(downloadableExplorer([...rows, { ...park, layer: 'BC Assessment Parcels' }])).toEqual([park, food])
})

it('shares only public Explorer layer ids, heatmap, dates and camera', () => {
  const base = 'https://example.test/explorer?lng=1&lat=2&z=10'
  const all = { from: '', to: '' }
  expect(explorerWebLink(base, initial, all, false)).toBe(base)
  const params = new URL(explorerWebLink(base, ['Food', 'Property Crime', 'untrusted'], range, true)).searchParams
  expect(Object.fromEntries(params)).toEqual({
    lng: '1',
    lat: '2',
    z: '10',
    datasets: 'crime,restaurants',
    heatmap: '1',
    ...range,
  })
  expect(new URL(explorerWebLink(base, [], all, false)).searchParams.get('datasets')).toBe('none')
})

function payload(features: unknown[]) {
  return new Response(new Uint8Array(gzipSync(strToU8(JSON.stringify({ type: 'FeatureCollection', features })))))
}

it('uses the public CRTC source only, orders LTE below 5G and preserves source years', async () => {
  const feature = (technology: string) => ({
    type: 'Feature',
    geometry: { type: 'MultiPolygon', coordinates: [] },
    properties: { technology, Year: 2024 },
  })
  const fetch = vi.fn(async () => payload([feature('5G'), feature('LTE')]))
  vi.stubGlobal('fetch', fetch)
  const coverage = await readWirelessCoverage(signal)
  expect(fetch).toHaveBeenCalledExactlyOnceWith(withBase(CRTC_WIRELESS_COVERAGE_GEOJSON_URL), { signal })
  expect(coverage.technologies).toEqual([
    { tech: 'LTE', year: 2024 },
    { tech: '5G', year: 2024 },
  ])
  expect(JSON.parse(coverage.json).features[0].properties).toMatchObject({ id: 1, technology: 'LTE' })
})

it('keeps the site inventory independent of coverage outages and groups unlisted licensees', async () => {
  const site = {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [-122, 54] },
    properties: { location: 'Tower', operators: ['Bell', 'Local'] },
  }
  const fetch = vi.fn(async () => payload([site]))
  vi.stubGlobal('fetch', fetch)
  const inventory = await readDataset('network', signal)
  expect(fetch).toHaveBeenCalledExactlyOnceWith(withBase(CELL_SITES_URL), { signal })
  expect(inventory.places[0]).toMatchObject({ operatorGroups: ['Bell', 'other'] })
  await expect(readWirelessCoverage(signal)).rejects.toThrow('No wireless coverage')
  vi.stubGlobal('fetch', async () => new Response('', { status: 503 }))
  expect((await readDataset('network', signal)).note).toContain('Unavailable')
})

it('reuses the wildlife reader while applying the Explorer label, date and colour', async () => {
  const path = '/data/wars/mock.geojson.gz'
  vi.stubGlobal('fetch', async (url: string) =>
    url === withBase('/data/wars/manifest.json')
      ? Response.json({ geojson: path, coverage: 'BC', sourceCitation: 'WARS', generatedAt: '2026-01-01' })
      : url === withBase(path)
        ? payload([
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [-122, 54] },
              properties: { species: 'Moose', accidentDate: '2024-03-30', year: 2024, quantity: 1 },
            },
          ])
        : new Response(null, { status: 404 }),
  )
  const report = await readExplorerLayer('wildlifeAccidents', signal)
  expect(report.places[0]).toMatchObject({
    title: 'Moose',
    layer: 'Wildlife Accidents',
    facts: { day: '2024-03-30' },
    color: '#a16207',
  })
})

it('reads just the additional route layer without repeating the base transit requests', async () => {
  const fetch = vi.fn(async () =>
    Response.json({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [-122.7, 54],
              [-122.6, 54],
            ],
          },
          properties: { routeId: 1, routeShortName: '1', routeLongName: 'Centre' },
        },
      ],
    }),
  )
  vi.stubGlobal('fetch', fetch)
  const routes = await readExplorerLayer('transitRoutes', signal)
  expect(routes.places[0]).toMatchObject({ layer: 'Transit Routes', facts: { route: '1' } })
  expect(fetch).toHaveBeenCalledExactlyOnceWith(withBase('/data/transit/prince_george_gtfs_routes.geojson'), { signal })
})
