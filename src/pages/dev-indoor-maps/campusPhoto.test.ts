import { expect, it } from 'vitest'
import { readExif } from '@/lib/photoMatching/exifPose'
import { projectToPhoto } from '@/lib/photoMatching/photoPose'
import type { ControlPair } from '@/lib/photoMatching/controlPose'
import { campusViewInRange, groundNear, matchPhoto, metresUnderground, photoCamera, photoFrame } from './campusPhoto'

// Synthetic scene, unrelated to any photograph or real-world location.
const frame = photoFrame({ lng: 0, lat: 0 })
const image = { width: 900, height: 600 }
const picture = { ...image, exif: readExif(null, image) }
const truth = {
  ...image,
  ...frame.origin,
  altitudeMeters: 8,
  bearing: 7,
  pitch: -5,
  roll: 3,
  k1: 0,
  k2: 0,
  focalPx: 790,
}
const pairs = [
  [-7, 1, -30],
  [11, 1, -30],
  [11, 10, -30],
  [-7, 10, -30],
  [0, 4, -13],
  [7, 4, -17],
  [2, 9, -42],
  [19, 2, -40],
].map(([east, height, south], i): ControlPair => {
  const spot = frame.at(east, height, south)
  const p = projectToPhoto(truth, spot.lng, spot.lat, height)!
  return { ...spot, id: String(i + 1), pixel: [p.x, p.y] }
})
const eye = frame.at(1, 8.5, 1.5)

it('solves the camera and unknown lens across multiple depths and heights', () => {
  const fit = matchPhoto(picture, eye, pairs)!
  expect(fit.rmsPx).toBeLessThan(0.02)
  expect(fit.heldOutMetresMax).toBeLessThan(0.01)
  expect(fit.pose.focalPx).toBeCloseTo(truth.focalPx, 0)
  expect(fit.pose.altitudeMeters).toBeCloseTo(truth.altitudeMeters, 2)
  expect(fit.pose.bearing).toBeCloseTo(truth.bearing, 2)
  expect(fit.pose.roll).toBeCloseTo(truth.roll, 2)
  expect(fit.pose.pitch).toBeCloseTo(truth.pitch, 2)
  expect(Math.hypot(...photoCamera(frame, fit.pose).camera.position.slice(0, 2))).toBeLessThan(0.01)
})

it('keeps recorded field of view and identifies the worst independent landmark check', () => {
  const exif = readExif({ FocalLengthIn35mmFormat: 32 }, image)
  const bad = pairs.map((p, i): ControlPair => (i === 6 ? { ...p, pixel: [p.pixel[0] + 60, p.pixel[1]] } : p))
  const fit = matchPhoto({ ...image, exif }, eye, bad)!
  expect(fit.pose.hfov).toBe(exif.fov!.horizontal)
  expect(fit.worstId).toBe('7')
  expect(fit.heldOutMetresMax).toBeGreaterThan(2)
})

it('holds the height, the place or the lens where they are', () => {
  const free = { height: false, place: false, lens: false }
  const high = matchPhoto(picture, eye, pairs, { ...free, height: true })!
  expect(high.pose.altitudeMeters).toBe(eye.elevation)
  const placed = matchPhoto(picture, eye, pairs, { ...free, place: true })!
  expect([placed.pose.lng, placed.pose.lat]).toEqual([eye.lng, eye.lat])
  expect(placed.pose.altitudeMeters).not.toBe(eye.elevation)
  expect(matchPhoto(picture, eye, pairs, { ...free, lens: true }, 55)!.pose.hfov).toBe(55)
  // Let go of a recorded lens that is wrong, as on a cropped photo.
  const cropped = { ...image, exif: readExif({ FocalLengthIn35mmFormat: 20 }, image) }
  expect(matchPhoto(cropped, eye, pairs, free)!.pose.focalPx).toBeCloseTo(truth.focalPx, 0)
})

it('notices a camera under the ground, and reads the ground beside a building', () => {
  const at = (altitudeMeters: number) => ({ ...frame.origin, altitudeMeters })
  expect(metresUnderground(at(89), () => 100)).toBe(11)
  expect(metresUnderground(at(99.8), () => 100)).toBeNull()
  expect(metresUnderground(at(89))).toBeNull()
  // No height within ten metres: a roof. The ground falls to the south.
  const sloping = ([lng, lat]: readonly number[]) => {
    const [x, , z] = frame.point({ lng, lat, elevation: 0 })
    return Math.hypot(x, z) < 10 ? null : 100 - z / 4
  }
  expect(groundNear(sloping, [0, 0])).toBeCloseTo(96, 6)
  expect(groundNear(() => null, [0, 0])).toBeNull()
})

it('rejects insufficient, repeated and collinear correspondences', () => {
  expect(matchPhoto(picture, eye, pairs.slice(0, 5))).toBeNull()
  expect(
    matchPhoto(
      picture,
      eye,
      pairs.map((p) => ({ ...p, ...eye })),
    ),
  ).toBeNull()
  expect(
    matchPhoto(
      picture,
      eye,
      pairs.map((p, i) => ({ ...p, pixel: [i * 100, i * 50] })),
    ),
  ).toBeNull()
  expect(
    matchPhoto(
      picture,
      eye,
      pairs.map((p, i) => ({ ...p, ...frame.at(i, 4, -4) })),
    ),
  ).toBeNull()
})

it('translates to east, north, up with the same focal length after roll and crop', () => {
  const { camera, scale } = photoCamera(frame, { ...truth, ...frame.at(-12, 8, -16) })
  expect(camera.position).toEqual([-12, 16, 8])
  expect(scale).toBeGreaterThan(1)
  expect((scale * truth.height) / 2 / Math.tan((camera.verticalFovDegrees * Math.PI) / 360)).toBeCloseTo(truth.focalPx)
})

it('keeps nearby cameras and allows distant aerials only when aimed at the model', () => {
  const camera = { bearing: 0, pitch: -12, roll: 0, hfov: 40 }
  const aerial: [number, number, number] = [0, 145, 700]
  expect(campusViewInRange([0, 0, 0], 0, camera)).toBe(true)
  expect(campusViewInRange(aerial, 0, camera)).toBe(true)
  expect(campusViewInRange(aerial, 0, { ...camera, bearing: 180 })).toBe(false)
  expect(campusViewInRange(aerial, 0, { ...camera, pitch: 65 })).toBe(false)
  expect(campusViewInRange([500, 145, 700], 0, camera)).toBe(false)
  expect(campusViewInRange([0, -500, 700], 0, camera)).toBe(false)
  expect(campusViewInRange([0, 145, 1700], 0, camera)).toBe(false)
})
