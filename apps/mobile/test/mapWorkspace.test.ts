import { describe, expect, it } from 'vitest'
import { cameraFor, filteredPlaces, featuresFor, point, type Place } from '@/lib/mapApps/places'
import { commitQueue } from '../src/storage/commitQueue'
import { EMPTY_STATE, parseAppState, serializeAppState } from '../src/storage/state'
import { regionalView } from '../src/maps/regions'

describe('phone map data', () => {
  it('matches text and layers, keeping source indexes aligned with search results', () => {
    const places: Place[] = [
      { title: 'Park', layer: 'Parks', detail: [], geometry: point(-123, 54) },
      { title: 'Bus stop', layer: 'Transit', detail: ['Pine Street'], geometry: point(-122, 53) },
      { title: 'Pine Street', layer: 'Parks', detail: ['Bus shelter'], geometry: point(-123, 54) },
    ]
    const results = filteredPlaces(places, 'pine BUS', ['Parks'])
    expect(results).toEqual([places[1]])
    expect(featuresFor(results).features[0].properties?.row).toBe(0)
    expect(cameraFor(places[0].geometry!)).toEqual({ lng: -123, lat: 54, z: 16 })
    expect(
      cameraFor({
        type: 'LineString',
        coordinates: [
          [-123, 53],
          [-121, 55],
        ],
      }),
    ).toMatchObject({ lng: -122, lat: 54 })
    expect(point(null, 0)).toBeUndefined()
    expect(point(-190, 10)).toBeUndefined()
  })
  it('round trips saved locations and still reads old packs without bookmarks', () => {
    expect(parseAppState(serializeAppState(EMPTY_STATE))).toEqual(EMPTY_STATE)
    const kept = { mode: 'parks', title: 'Pine', camera: { lng: -122, lat: 54, z: 12 } }
    const text = JSON.stringify({ ...EMPTY_STATE, saved: [kept, { ...kept, mode: 'unknown' }, { ...kept, project: '../../files' }] })
    expect(parseAppState(text).saved).toEqual([kept])
  })
  it('omits missing observations and keeps zero when comparing regional densities', () => {
    const rows = [0, 1, 2, null].map(
      (n, i): GeoJSON.Feature => ({
        type: 'Feature',
        geometry: point(i, 54)!,
        properties: { communityName: String(i), transitStopDensity: n, parkAmenityDensity: 2 - i },
      }),
    )
    const result = regionalView(rows, 'correlate', 0)
    expect(result.places.map((p) => p.title)).toEqual(['2', '1', '0'])
    expect(result.note).toContain('-1.000')
  })
})
describe('durable field edits', () => {
  it('reports a failed write, keeps the prior document and lets a queued save retry', async () => {
    const published: number[] = []
    let first = true
    const q = commitQueue(
      0,
      async () => {
        if (first) {
          first = false
          throw Error('disk full')
        }
      },
      (n) => published.push(n),
    )
    const failed = q.update((n) => n + 10)
    const other = q.update((n) => n + 1)
    await expect(failed).rejects.toThrow('disk full')
    await other
    expect(published).toEqual([1])
    await expect(
      q.update(() => {
        throw Error('invalid')
      }),
    ).rejects.toThrow('invalid')
    await q.update((n) => n + 10)
    await q.flush()
    expect(published).toEqual([1, 11])
  })
})
