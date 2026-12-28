import { describe, expect, it } from 'vitest'
import type { PhotoWater } from './photoFeatures'
import { buildHitBuffer } from './photoHitBuffer'
import type { PhotoPose } from './photoPose'
import { matchPhotoWater } from './photoWater'
import { pointInPolygon } from './visibility'

// A made-up view over a flat plain. The photographed water is north of the eye, the initial camera looks south.
const ground = { elevationAt: () => 0 }
const camera: PhotoPose = {
  lng: 0,
  lat: 0,
  altitudeMeters: 400,
  bearing: 180,
  pitch: -32,
  roll: 0,
  width: 288,
  height: 216,
  focalPx: 288,
  k1: 0,
  k2: 0,
}
const lake: PhotoWater = {
  kind: 'lake',
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [-0.002, 0.004],
        [-0.001, 0.009],
        [0.003, 0.008],
        [0.001, 0.003],
        [-0.002, 0.004],
      ],
      [
        [0, 0.005],
        [0, 0.006],
        [0.0007, 0.006],
        [0, 0.005],
      ],
    ],
  },
}
const river: PhotoWater = {
  kind: 'river',
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [-0.001, 0.002],
        [0, 0.005],
        [-0.003, 0.011],
        [-0.001, 0.011],
        [0.001, 0.005],
        [0, 0.002],
        [-0.001, 0.002],
      ],
    ],
  },
}
function picture(water: PhotoWater, bearing: number) {
  const hits = buildHitBuffer({ ...camera, bearing }, ground, { width: camera.width })
  const data = new Uint8ClampedArray(hits.lng.length * 4)
  for (let i = 0; i < hits.lng.length; i++) {
    const wet = pointInPolygon(water.geometry, hits.lng[i], hits.lat[i])
    data.set(wet ? [128, 130, 95, 255] : [128, 130, 150, 255], 4 * i)
  }
  return { width: camera.width, height: camera.height, data }
}

const checkpoint = async () => {}
describe('river and lake matching', () => {
  it.each([lake, river])('finds a $kind from the opposite heading without a traced mask', async (water) => {
    const result = await matchPhotoWater(picture(water, 2), ground, [water], [camera], checkpoint)
    expect(result.status).toBe('match')
    if (result.status !== 'match') return
    expect(result.kind).toBe(water.kind)
    expect(Math.abs(result.angles.bearing - 2)).toBeLessThanOrEqual(2)
  })

  it('keeps a tie between indistinguishable shores open', async () => {
    const opposite: PhotoWater = {
      kind: 'lake',
      geometry: {
        type: 'Polygon',
        coordinates: (lake.geometry as GeoJSON.Polygon).coordinates.map((ring) => ring.map(([x, y]) => [-x, -y])),
      },
    }
    const result = await matchPhotoWater(picture(lake, 0), ground, [lake, opposite], [camera], checkpoint)
    expect(result.status).toBe('ambiguous')
  })

  it('does not promote a mapped lake without evidence in the picture', async () => {
    const photo = picture(lake, 0)
    photo.data.fill(100)
    expect(await matchPhotoWater(photo, ground, [lake], [camera], checkpoint)).toEqual({ status: 'weak' })
  })

  it('does not infer a direction from a single straight boundary', async () => {
    const edge: PhotoWater = {
      kind: 'lake',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, -1],
            [1, -1],
            [1, 1],
            [0, 1],
            [0, -1],
          ],
        ],
      },
    }
    expect(await matchPhotoWater(picture(edge, 0), ground, [edge], [camera], checkpoint)).toEqual({ status: 'weak' })
  })

  it('yields between bearings so the worker can cancel a removed picture', async () => {
    let passes = 0
    await expect(
      matchPhotoWater(picture(lake, 0), ground, [lake], [camera], async () => {
        if (++passes === 2) throw Error('cancelled')
      }),
    ).rejects.toThrow('cancelled')
    expect(passes).toBe(2)
  })
})
