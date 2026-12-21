import { afterEach, describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { amendmentMap } from '@/maps/bcassessment/bylaws/amendmentMap'
import { amendmentsOnExhibits } from '@/maps/bcassessment/bylaws/zoningHistory'
import { zoningExhibitNumbers } from '@/maps/bcassessment/bylaws/zoningExhibits'
import { parcelDrawing } from '@/maps/bcassessment/bylaws/parcelDrawing'
import { parcelArchive, type ParcelObservation } from '@/maps/bcassessment/bylaws/parcelComparisonCore'
import { normalizePid } from '@/maps/bcassessment/bylaws/cityLayers'
import { recordKeys, parcelEvents } from '@/maps/bcassessment/bylaws/parcelEvents'
import { checkParcel, cityDates, compareDates, datedRecords } from '../src/tools/parcelReads'
import { reader } from '../src/maps/source'

vi.mock('@/maps/bcassessment/bylaws/scheduleKMap', () => ({
  scheduleKMap: async () =>
    JSON.parse(
      gunzipSync(readFileSync('../../packages/legal-rules/spatial/prince-george-schedule-k.geojson.gz')).toString(),
    ),
}))
const rectangle = (west: number, east: number): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [west, 53.91],
      [east, 53.91],
      [east, 53.911],
      [west, 53.911],
      [west, 53.91],
    ],
  ],
})
const geometry = rectangle(-122.77, -122.76)
const signal = new AbortController().signal
afterEach(() => vi.unstubAllGlobals())

describe('Field assessment review', () => {
  it('keeps verified links and civic candidates distinct in the same year selection', () => {
    const rows = [
      { id: '1', pid: '009-887-288', geometry },
      { id: '2', pid: '012625612', geometry },
    ]
    expect(
      amendmentMap('2024', false, rows, (p) => p).features.find((f) => f.properties?.id === '1')?.properties?.precise,
    ).toBe(true)
    expect(amendmentMap('all', false, rows, (p) => p).features.some((f) => f.properties?.id === '2')).toBe(false)
    expect(
      amendmentMap('all', true, rows, (p) => p).features.find((f) => f.properties?.id === '2')?.properties?.precise,
    ).toBe(false)
    expect(amendmentMap('9999', true, rows, (p) => p).features).toEqual([])
  })
  it('uses published lineage instead of guessing a missing legal description', () => {
    expect(recordKeys('032592493', 'Glendale').legal[0]?.lot).toBe('8')
    expect(recordKeys(null, 'Glendale').legal).toEqual([])
    expect(parcelEvents(null, [])).toEqual([])
  })
  it('discards invalid archive dates and fails closed on incomplete features', async () => {
    const layer = { count: 2, hash: '0'.repeat(64) }
    const good = { observedAt: '2025-10-01', parcels: layer, zoning: layer } as ParcelObservation
    const archive = parcelArchive(
      async <T>(path: string) =>
        (path.endsWith('index.json')
          ? { version: 1, snapshots: [{ ...good, observedAt: 'bad' }, good] }
          : { type: 'FeatureCollection', features: [] }) as T,
      0,
    )
    expect(await archive.readParcelObservations(signal)).toEqual([good])
    await expect(archive.readObservation(good, signal)).rejects.toThrow('Incomplete City observation')
  })
  it('links one archived parcel to both later children on a common BC Albers map', async () => {
    const earlier = {
      observedAt: '2025-01-01',
      parcels: { count: 1, hash: 'a'.repeat(64), source: { observedAt: '2025-01-01' } },
      zoning: { count: 0, hash: 'c'.repeat(64), source: { observedAt: '2025-01-01' } },
    } as ParcelObservation
    const later = {
      ...earlier,
      observedAt: '2026-02-01',
      parcels: { ...earlier.parcels, count: 2, hash: 'b'.repeat(64) },
    }
    const child = rectangle(-122.77, -122.765)
    vi.stubGlobal('fetch', async (url: string) =>
      Response.json({
        type: 'FeatureCollection',
        features: (url.includes(earlier.parcels.hash)
          ? [geometry]
          : url.includes(later.parcels.hash)
            ? [child, rectangle(-122.765, -122.76)]
            : []
        ).map((g, i) => ({
          type: 'Feature',
          geometry: g,
          properties: { ParcelID: String(url.includes(earlier.parcels.hash) ? '000000012' : '00000000' + i) },
        })),
      }),
    )
    const pair = { from: earlier, to: later, geometry: child, pid: '000000000' }
    const result = await compareDates(reader(signal), pair)
    expect(result.hasSplit).toBe(true)
    expect(result.overlaps).toHaveLength(2)
    expect(result.overlaps[0].earlierShare).toBeCloseTo(0.5)
    expect(result.overlaps[0].laterShare).toBeCloseTo(1)
    const frame = parcelDrawing([child, geometry], 320, 208)
    expect(frame.project(-122.765, 53.91)[0]).toBeCloseTo(
      (frame.project(-122.77, 53.91)[0] + frame.project(-122.76, 53.91)[0]) / 2,
      2,
    )
    await expect(compareDates(reader(signal), { ...pair, from: later, to: earlier })).rejects.toThrow('later')
  })
})

it.skipIf(process.env.PGMAPS_LIVE_ASSESSMENT !== '1')(
  'compares the same Glendale parcel across archived and live City layers',
  async () => {
    const rows: GeoJSON.FeatureCollection<GeoJSON.Polygon, { pid: string; address: string }> = JSON.parse(
      readFileSync('../../public/data/bc-assessment/parcels.geojson', 'utf8'),
    )
    const pid = '032592493'
    const parcel = rows.features.find((f) => normalizePid(f.properties.pid) === pid)!
    const site = { pid, geometry: parcel.geometry }
    const r = reader(signal)
    const screen = await checkParcel(r, site)
    const amendments = amendmentsOnExhibits(pid, zoningExhibitNumbers(screen.overlays))
    console.log(
      'Screen',
      screen.cityZoning,
      screen.parcelArea,
      amendments.map((x) => [x.amendment.number, x.basis]),
      screen.overlays.filter((o) => o.status === 'unavailable').length,
    )
    expect(amendments.some((x) => x.amendment.number === '9436' && x.basis === 'exhibit')).toBe(true)
    const records = await datedRecords(r, { pid, address: parcel.properties.address, city: screen.cityParcel })
    console.log(
      'City',
      records.feeds.map((f) => [f.kind, f.status, f.records.length]),
      records.events.length,
    )
    const dates = await cityDates(r)
    // The July 2025 GIS snapshot has a gap at Glendale. Do not infer a lot
    // from an adjoining polygon that touches only the edge.
    const earliest = dates.find((d) => d.observedAt.startsWith('2025-07-28'))
    const october = dates.find((d) => d.observedAt.startsWith('2025-10-01'))!
    if (earliest) expect((await compareDates(r, { ...site, from: earliest, to: october })).overlaps).toHaveLength(0)
    const first = await compareDates(r, { ...site, from: october, to: dates.at(-1)! })
    console.log('Archive', dates.length, first.overlaps.length, first.hasSplit)
    expect(first.overlaps.length).toBeGreaterThan(0)
    const second = await compareDates(r, { ...site, from: 'exhibit', to: 'live' })
    console.log(
      'Live',
      second.overlaps.length,
      second.later.zoning.map((z) => z.code),
    )
    expect(second.overlaps.length).toBeGreaterThan(0)
  },
  120000,
)
