import { expect, it } from 'vitest'
import { findBuildingViews, type BuildingSearch } from './buildingFit'
import { buildingProfile } from './buildingProfile'
import { readExif } from './exifPose'
import { cameraFile, parseMatchedCamera, readCameraFile } from './matchedCamera'

// Two synthetic wings, north of the eye. Render the test image independently
// with a pinhole lens, not the angular profile used by the search.
const mesh = {
  base: 0,
  positions: new Float32Array([
    -14, 9, -30, 2, 9, -30, 2, 9, -33, -14, 9, -33, 2, 12, -30, 13, 12, -30, 13, 12, -33, 2, 12, -33,
  ]),
  indices: new Uint32Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]),
}
function fixture(width = 180): BuildingSearch {
  const height = 120,
    focal = 130
  const data = new Uint8Array(width * height * 4)
  for (let x = 0; x < width; x++) {
    const east = ((x - width / 2) * 30) / focal
    const roof = east > 13 || east < -14 ? 0 : east > 2 ? 12 : 9
    for (let y = 0; y < height; y++) {
      const h = 1.6 + ((height / 2 - y) * 30) / focal
      const wall = roof > 0 && h < roof && h > 0
      data.set(wall ? [78, 79, 76, 255] : h <= 0 ? [107, 107, 107, 255] : [150, 192, 240, 255], (y * width + x) * 4)
    }
  }
  return {
    mesh,
    eye: [0, 1.6, 0],
    pixels: { width, height, data },
    picked: true,
    exif: readExif(null, { width, height }),
    seed: { bearing: 357, hfov: (2 * Math.atan(width / (2 * focal)) * 180) / Math.PI },
  }
}
it('follows the stepped roof across north from a nearby heading', () => {
  const [best] = findBuildingViews(fixture())
  expect(best).toBeDefined()
  expect(Math.min(best.bearing, 360 - best.bearing)).toBeLessThan(5)
  expect(Math.abs(best.pitch)).toBeLessThan(4)
  // The wall spans 117 of 180 pixels. Sky over level ground fills the other columns.
  const wallColumns = (best.columns * 117) / 180
  expect(best.matched).toBeGreaterThan(wallColumns * 0.9)
  expect(best.error).toBeLessThan(3)
})
it('leaves a picture without a sky boundary for manual alignment', () => {
  const input = fixture()
  input.pixels.data.fill(75)
  expect(findBuildingViews(input)).toEqual([])
})
it('keeps the nearest ledge and the highest visible roof separate', () => {
  const profile = buildingProfile(mesh)
  expect(profile.height(9, -31)).toBe(12)
  expect(profile.height(-9, -31)).toBe(9)
  expect(profile.height(0, 0)).toBe(0)
  const { front, rise } = profile.panorama(0, 1.6, 0, 1)
  expect(front[0]).toBeCloseTo(30, 0)
  expect(rise[0]).toBeCloseTo((9 - 1.6) / 30, 2)
  expect(front[180]).toBe(0)
})
it('round trips one camera in the Visual Quality format and several by name', () => {
  const pose = { lng: 0, lat: 0, altitudeMeters: 1.6, hfov: 60, bearing: 2, pitch: 10, roll: -1 }
  const a = { name: 'one.png', pose }
  const b = { name: 'two.jpg', pose: { ...pose, bearing: 35 } }
  expect(parseMatchedCamera(cameraFile([a]))).toMatchObject({ ...pose, photoName: a.name, trusted: false })
  expect(readCameraFile(cameraFile([a, b]))).toMatchObject([
    { ...pose, photoName: a.name },
    { ...b.pose, photoName: b.name },
  ])
  expect(() => readCameraFile(cameraFile([{ ...a, pose: { ...pose, hfov: 0 } }]))).toThrow(/field of view/)
})

it('searches unlocated views from ground samples without assuming a compass heading', () => {
  const request = fixture(140)
  const [view] = findBuildingViews({
    ...request,
    eye: [-55, 1.6, 35],
    survey: [
      [0, 1.6, 0],
      [10, 1.6, 10],
    ],
    seed: undefined,
  })
  expect(view).toBeDefined()
  expect(view.matched / view.columns).toBeGreaterThan(0.66)
  expect(findBuildingViews({ ...request, survey: [] })).toEqual([])
})
