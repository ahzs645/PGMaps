import { describe, expect, it, vi } from 'vitest'
import { pressCluster } from '../src/maps/pressCluster'
import type { Place } from '@/lib/mapApps/places'
import { clusterZoom, resultTarget } from '@/lib/mapApps/resultCamera'

const place = (geometry?: GeoJSON.Geometry): Place => ({ title: 'Test', layer: 'Locations', detail: [], geometry })
const site = place({ type: 'Point', coordinates: [-122.7, 53.9] })
const line = place({
  type: 'LineString',
  coordinates: [
    [-123, 53],
    [-122, 53],
    [-121, 54],
  ],
})
const basin = place({
  type: 'Polygon',
  coordinates: [
    [
      [-127, 50],
      [-122, 50],
      [-122, 57],
      [-127, 57],
      [-127, 50],
    ],
  ],
})

describe('result camera', () => {
  it('skips invalid and unlocated records, including a catalogue with no pins', () => {
    expect(resultTarget([place(), place({ type: 'Point', coordinates: [NaN, 53] })], 10)).toBeUndefined()
    expect(resultTarget([place({ type: 'Point', coordinates: [-122, 91] }), site], 10)).toEqual({
      lng: -122.7,
      lat: 53.9,
      z: 15,
    })
  })
  it('avoids fitting a zero-area box or backing away from a close point', () => {
    expect(resultTarget([site, site], 17)).toEqual({ lng: -122.7, lat: 53.9, z: 17 })
    expect(
      resultTarget(
        [
          place({
            type: 'LineString',
            coordinates: [
              [1, 3],
              [1, 3],
            ],
          }),
        ],
        4,
      ),
    ).toEqual({ lng: 1, lat: 3, z: 15 })
  })
  it('fits every end of a route, area, or mixed filtered set', () => {
    expect(resultTarget([line], 14)).toEqual({ bounds: [-123, 53, -121, 54] })
    expect(resultTarget([basin, line, place()], 14)).toEqual({ bounds: [-127, 50, -121, 57] })
  })
  it('opens a large map on its records, not on one stray far away, and still fits them all on request', () => {
    const city = Array.from({ length: 1200 }, (_, i) =>
      place({ type: 'Point', coordinates: [-122.8 + (i % 40) / 200, 53.85 + Math.floor(i / 40) / 200] }),
    )
    const all = [...city, place({ type: 'Point', coordinates: [-120.6, 50.7] })]
    const opened = resultTarget(all, 4, [-140, 48, -114, 60])
    expect(opened && 'bounds' in opened && opened.bounds[1]).toBeGreaterThan(53.8)
    expect(resultTarget(all, 4)).toMatchObject({ bounds: [-122.8, 50.7, -120.6, expect.any(Number)] })
  })
  it('preserves a useful opening view and reframes a blank one or a single basin in a regional layer', () => {
    const other = place({ type: 'Point', coordinates: [-129, 55] })
    expect(resultTarget([site, other], 10, [-123, 53, -122, 54])).toBeUndefined()
    expect(resultTarget([site, other], 10, [0, 0, 1, 1])).toEqual({ bounds: [-129, 53.9, -122.7, 55] })
    expect(resultTarget([basin, other], 12, [-126, 53, -125, 54])).toEqual({ bounds: [-129, 50, -122, 57] })
    expect(resultTarget([basin, line], 12, [-123, 53, -122, 54])).toBeUndefined()
    expect(resultTarget([basin, line], 15, [-122.8, 53.9, -122.7, 53.95])).toEqual({ bounds: [-127, 50, -121, 57] })
    expect(resultTarget([site, line], 4, [-140, 41, -100, 63])).toEqual({ bounds: [-123, 53, -121, 54] })
  })
  it('uses cluster expansion zoom, with a bounded fallback if the source changed', () => {
    expect(clusterZoom(7, 13)).toBe(13)
    expect(clusterZoom(8.8)).toBe(9)
    expect(clusterZoom(11, 9)).toBe(12)
    expect(clusterZoom(11, NaN)).toBe(12)
    expect(clusterZoom(14, 30)).toBe(22)
  })
})

it('consumes cluster taps before the map cancels the zoom and only inspects small place groups', () => {
  const properties = { cluster: true, cluster_id: 14, point_count: 3 }
  const feature: GeoJSON.Feature = { type: 'Feature', geometry: { type: 'Point', coordinates: [-123, 54] }, properties }
  const event = { nativeEvent: { features: [feature] }, stopPropagation: vi.fn() }
  const source = { getClusterExpansionZoom: vi.fn(async () => 9), getClusterLeaves: vi.fn(async () => [feature]) }
  const expand = vi.fn(async () => {})
  expect(pressCluster(event, source, expand, false)).toBe(true)
  expect(event.stopPropagation).toHaveBeenCalledBefore(expand)
  expect(source.getClusterExpansionZoom).toHaveBeenCalledWith(14)
  expect(expand).toHaveBeenCalledWith(-123, 54, expect.any(Promise), undefined)
  expect(source.getClusterLeaves).not.toHaveBeenCalled()
  pressCluster(event, source, expand, true)
  expect(source.getClusterLeaves).toHaveBeenCalledWith(14, 3, 0)
  properties.point_count = 200
  pressCluster(event, source, expand, true)
  expect(source.getClusterLeaves).toHaveBeenCalledTimes(1)
  properties.cluster = false
  expect(pressCluster(event, source, expand, true)).toBe(false)
  expect(event.stopPropagation).toHaveBeenCalledTimes(3)
})
