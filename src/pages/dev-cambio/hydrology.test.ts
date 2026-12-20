import { describe, expect, it } from 'vitest'
import { settled, testRegistry } from '@/lib/state/testing'
import { lastRead } from '@/lib/state/results'
import { fromFwa, fromRfc, periodClass, stale, readLocalFile } from './hydrology'
import { intersectsView, basinUrl, parseStreams, parseStations, streamUrl } from './sources'
import { stationsAtom, basinAtom } from './state/reads'

const line: GeoJSON.Feature<GeoJSON.LineString, Record<string, unknown>> = {
  type: 'Feature',
  geometry: {
    type: 'LineString',
    coordinates: [
      [-122, 52, 600],
      [-122, 52.1, 750],
    ],
  },
  properties: {
    linear_feature_id: 2,
    gradient: 0.0741,
    upstream_area_ha: 11034.6374,
    blue_line_key: 4,
    downstream_route_measure: 0,
    stream_order: 5,
  },
}
const station = {
  Station_ID: '08TEST',
  LONGITUDE: -122,
  LATITUDE: 52,
  Current_Reading_: 'H= -0.321 (m), Q= 0 (m3/s)',
  Return_Period: '=2-5Y',
  Updated_at: 1_700_000_000_000,
}
const collection = { type: 'FeatureCollection' as const, features: [line] }
describe('B.C. stream explorer', () => {
  it('reverses increasing FWA measures once, keeping Z, units and zero outlet measure', () => {
    const stream = fromFwa(line)!
    expect(stream.geometry.coordinates[0][2]).toBe(750)
    expect(line.geometry.coordinates[0][2]).toBe(600)
    expect(stream.properties).toMatchObject({ order: 5, lengthM: null, routeId: '4', id: '2' })
    expect(stream.properties.gradientPct).toBeCloseTo(7.41)
    expect(stream.properties.upstreamKm2).toBeCloseTo(110.346374)
    expect(basinUrl(stream.properties)).toContain('blue_line_key=4&downstream_route_measure=0')
    expect(readLocalFile({ ...collection, features: [stream] }).streams).toEqual([stream])
  })
  it('includes crossings and excludes reaches entirely in the pan buffer', () => {
    const segment = fromFwa(line)!
    expect(intersectsView(segment, { west: -123, east: -121, south: 52.02, north: 52.06 })).toBe(true)
    expect(intersectsView(segment, { west: -121, east: -120, south: 52, north: 53 })).toBe(false)
  })
  it('marks partial responses and rejects missing geometry', () => {
    const result = parseStreams({
      ...collection,
      features: Array.from({ length: 2001 }, (_, i) => ({ ...line, properties: { linear_feature_id: i } })),
    })
    expect(result.partial).toBe(true)
    expect(result.streams).toHaveLength(2000)
    expect(() => parseStreams({ ...collection, features: [{ ...line, properties: {} }] })).toThrow()
    expect(() => parseStations({})).toThrow()
  })
  it('limits the network at low zoom and skips distant regions', () => {
    const bounds = { west: -123, south: 52, east: -122, north: 53 }
    expect(streamUrl({ bounds, zoom: 7.99 })).toBeNull()
    expect(streamUrl({ bounds: { ...bounds, west: -90, east: -89 }, zoom: 12 })).toBeNull()
    expect(new URL(streamUrl({ bounds, zoom: 8 })!).searchParams.get('filter')).toEqual('stream_order >= 6')
    expect(new URL(streamUrl({ bounds, zoom: 11 })!).searchParams.has('filter')).toBe(false)
  })
  it('distinguishes zeros, level only, flow only, missing and unclassified observations', () => {
    expect(fromRfc(station)?.properties).toMatchObject({ levelM: -0.321, dischargeM3s: 0, returnPeriod: '2-5Y' })
    const reading = (Current_Reading_: string) => fromRfc({ ...station, Current_Reading_ })?.properties
    expect(reading('Q= 549 (m³/s)')).toMatchObject({ levelM: null, dischargeM3s: 549 })
    expect(reading('H= 0 (m)')).toMatchObject({ levelM: 0, dischargeM3s: null })
    expect(reading('NO DATA')).toMatchObject({ levelM: null, dischargeM3s: null })
    expect(periodClass('NO RTP').label).toBe('Unclassified')
    expect(periodClass('<1Y').min).toBe(0)
    expect(periodClass('2-5Y').min).toBe(2)
    expect(periodClass('>100Y').min).toBe(10)
  })
  it('warns about old, missing and future update times', () => {
    const time = fromRfc(station)!.properties.updatedAt
    expect(stale(time, station.Updated_at)).toBe(false)
    expect(stale(time, station.Updated_at + 86_400_001)).toBe(true)
    expect(stale(null, station.Updated_at)).toBe(true)
    expect(stale(time, station.Updated_at - 1)).toBe(true)
  })
  it('keeps reads independent and treats an empty boundary as unavailable', async () => {
    const registry = testRegistry({
      dataFiles: {
        json: async <T>(url: string) => ({ features: url === 'gauges' ? [{ attributes: station }] : [] }) as T,
      },
    })
    try {
      const gauges = lastRead(await settled(registry, stationsAtom('gauges')))
      expect(gauges.data?.gauges[0].properties.id).toBe('08TEST')
      expect(lastRead(await settled(registry, basinAtom('outlet'))).error).toContain('No catchment')
    } finally {
      registry.dispose()
    }
  })
})
