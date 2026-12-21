import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it, vi, afterEach } from 'vitest'
import { filteredPlaces, featuresFor } from '@/lib/mapApps/places'
import { featureDetails } from '@/lib/mapApps/featureDetails'
import { resultTable, tableSelection } from '@/lib/mapApps/resultTable'
import { ENMODS_CATEGORIES, filterLocations, isPlaced, readEnmods, recencyCutoff } from '@/maps/enmods/snapshot'
import { readDataset } from '../src/maps/datasets'
import { monitoring, monitoringSince } from '../src/maps/monitoring'
import type { Reader } from '../src/maps/source'

afterEach(() => vi.unstubAllGlobals())

const geo = { type: 'Point', coordinates: [-123, 54] }
const props = {
  ID: 'E7',
  TYPE: 'Well',
  GROUP_NAMES: ['1', '2'],
  ESTABLISHED_DATE: '2011-06-07',
  CLOSED_DATE: '2026-02-01',
  LATEST_FIELD_VISIT: '2024-06-07',
  FIELD_VISIT_COUNT: 3,
  OBSERVATION_COUNT: 17,
  ELEVATION: 0,
  ELEVATION_UNITS: 'm',
}
const authorizations = { 1: { description: 'North Mill' }, 2: { description: 'River Works' } }
function endpoint(fail = false, count = 3) {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/manifest.json'))
      return Response.json({
        locations: count,
        files: { locations: { path: 'places' }, authorizations: { path: 'permits' } },
      })
    if (url.endsWith('/permits')) return fail ? new Response(null, { status: 503 }) : Response.json(authorizations)
    if (!url.endsWith('/places')) throw Error('Unexpected request')
    return Response.json({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: geo, properties: props },
        { type: 'Feature', geometry: geo, properties: { ID: 'E8' } },
        { type: 'Feature', geometry: null, properties: { ID: 'E9' } },
      ],
    })
  })
}

it('keeps permit-holder pairs searchable and the visit fields sortable in saved areas', async () => {
  endpoint()
  const { places } = await readDataset('monitoring', new AbortController().signal)
  const rows = JSON.parse(JSON.stringify(places))
  expect(places.map((p) => p.title)).toEqual(['E7', 'E8'])
  expect(filteredPlaces(rows, 'north mill E7', [])).toHaveLength(1)
  expect(filteredPlaces(rows, '', ['Groundwater']).map((p) => p.title)).toEqual(['E8'])
  const details = featureDetails('monitoring', rows[0])
  expect(details.primary).toEqual(['Last visit · 2024-06-07', 'Visits · 3'])
  expect(details.more).toEqual(
    expect.arrayContaining([
      'Authorization · 1 · North Mill',
      'Authorization · 2 · River Works',
      'Observations · 17',
      'Closed · 2026-02-01',
      'Elevation · 0 m',
    ]),
  )
  const table = resultTable(rows, rows)
  const column = (label: string) =>
    table.rows.map((row) => row.cells[table.columns.findIndex((c) => c.label === label)])
  expect(column('Field visits')).toEqual([3, 0])
  const index = table.columns.findIndex((c) => c.id === 'monitoring-visits')
  expect(tableSelection(table, '', '', { index, direction: 'asc' }).map((r) => r.place.title)).toEqual(['E8', 'E7'])
  expect(tableSelection(table, 'river works', '').map((r) => r.place.title)).toEqual(['E7'])
  expect(column('Established')).toEqual(['2011-06-07', null])
  expect(column('Holder')).toEqual(['North Mill; River Works', null])
  expect(monitoringSince(rows, '2024-06-07')).toHaveLength(1)
  expect(monitoringSince(rows, '2024-06-08')).toHaveLength(0)
  expect(monitoringSince(rows, null)).toHaveLength(2)
  expect(JSON.stringify(featuresFor(rows))).not.toContain('North Mill')
})

it('keeps numbered permits when the separate holder file fails, but rejects a mismatched snapshot', async () => {
  endpoint(true)
  const { places, note } = await readDataset('monitoring', new AbortController().signal)
  expect(note).toContain('holders unavailable')
  expect(places[0].detail).toContain('Authorization · 1 · Holder unavailable')
  endpoint(false, 2)
  await expect(readDataset('monitoring', new AbortController().signal)).rejects.toThrow('manifest')
})

it('matches each web recency window and site category against the shipped BC extract', async () => {
  const json = async <T>(path: string): Promise<T> => {
    const file = path.split('/').pop()!
    const bytes = readFileSync(
      new URL('../../../vendor/bcdatamapper/datascrapers/bc/enmods/output/' + file, import.meta.url),
    )
    return JSON.parse((file.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString())
  }
  const snapshot = await readEnmods(json)
  const { places } = await monitoring({ json, signal: new AbortController().signal } as Reader)
  expect(places.length).toBe(snapshot.manifest.locations - snapshot.manifest.withoutCoordinates)
  for (const interval of ['all', '2y', '10y'] as const) {
    const since = recencyCutoff(interval, new Date('2026-12-04T00:00:00Z'))
    const web = filterLocations(snapshot.locations, snapshot.authorizations, {
      search: '',
      visitedSince: since,
      categories: new Set(ENMODS_CATEGORIES.map((c) => c.id)),
    }).filter(isPlaced)
    const rows = monitoringSince(places, since)
    expect(rows.map((p) => p.facts?.monitoring?.id)).toEqual(web.map((p) => p.properties.ID))
  }
  expect(new Set(places.map((p) => p.layer))).toEqual(new Set(ENMODS_CATEGORIES.map((c) => c.label)))
})
