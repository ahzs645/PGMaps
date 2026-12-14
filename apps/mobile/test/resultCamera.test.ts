import { describe, expect, it } from 'vitest'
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
