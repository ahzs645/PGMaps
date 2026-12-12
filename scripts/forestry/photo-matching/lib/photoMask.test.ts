import assert from 'node:assert/strict'
import { test } from 'node:test'
import { visiblePhotoMask } from './photoMask'
const hits = {
  width: 6,
  height: 1,
  photoWidth: 18,
  photoHeight: 3,
  poseKey: 'test',
  // The fifth pixel sees sky. The last ray hits a near ridge outside the polygon.
  lng: Float64Array.from([1, 2, 3, 4, NaN, 1]),
  lat: Float64Array.from([2, 2, 2, 2, NaN, 0.1]),
  distance: new Float32Array(6),
  elevation: new Float32Array(6),
}
const road: GeoJSON.Feature = {
  type: 'Feature',
  properties: {},
  geometry: {
    type: 'LineString',
    coordinates: [
      [1, 2],
      [3, 4],
    ],
  },
}
const ground: GeoJSON.Feature = {
  type: 'Feature',
  properties: {},
  geometry: {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [0, 1],
          [5, 1],
          [5, 4],
          [0, 4],
          [0, 1],
        ],
        [
          [1.5, 1.5],
          [1.5, 2.5],
          [2.5, 2.5],
          [2.5, 1.5],
          [1.5, 1.5],
        ],
      ],
    ],
  },
}
test('preserves feature indices and skips holes, sky and intervening terrain', () => {
  assert.deepEqual(visiblePhotoMask(hits, [road, ground]), {
    width: 6,
    height: 1,
    spans: [
      [0, 0, 1, 1],
      [0, 2, 4, 1],
    ],
  })
  assert.equal(visiblePhotoMask(hits, [road]), undefined)
})
