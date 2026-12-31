import { expect, it } from 'vitest'
import type { OverlapCamera } from '@/lib/photoMatching/photoOverlap'
import { projectToPhoto } from '@/lib/photoMatching/photoPose'
import { seededRandom } from '@/lib/seededRandom'
import { photoFrame } from '../campusPhoto'
import { cameraAmid } from './cameraAmid'
import { cameraFrom, type Seen } from './seenTwice'

const frame = photoFrame({ lng: -122.8138, lat: 53.8922 })
const camera = (x: number, z: number, bearing: number, hfov = 56): OverlapCamera & { hfov: number } => ({
  ...(({ lng, lat }) => ({ lng, lat }))(frame.at(x, 762, z)),
  altitudeMeters: 762,
  bearing,
  pitch: 2,
  roll: 1,
  width: 360,
  height: 480,
  focalPx: 180 / Math.tan((hfov * Math.PI) / 360),
  hfov,
  k1: 0,
  k2: 0,
})
const asked = camera(-0.7, 0.9, 5)
/** Things on the walls and floor of a corridor, of which a share is looked for where something else is. */
function things(wrong: number): Seen[] {
  const random = seededRandom(7)
  return Array.from({ length: 400 }, () => frame.at(random() * 6 - 3, 760.5 + random() * 3, -3 - random() * 9)).flatMap(
    (at) => {
      const p = projectToPhoto(asked, at.lng, at.lat, at.elevation)
      if (!p || p.x < 0 || p.x > 360 || p.y < 0 || p.y > 480) return []
      return [{ at, pixel: random() < wrong ? [random() * 360, random() * 480] : [p.x, p.y] } satisfies Seen]
    },
  )
}
const start = camera(0.5, 0, 0, 58)

it('finds the camera when nearly half of the things are wrong, which a fit of them all cannot', () => {
  const seen = things(0.45)
  expect(cameraFrom(start, seen)).toBeNull()
  const fit = cameraAmid(start, seen)!
  const [x, , z] = frame.point({ ...fit.camera, elevation: fit.camera.altitudeMeters })
  expect(Math.hypot(x + 0.7, z - 0.9)).toBeLessThan(0.15)
  expect(fit.sound).toBe(true)
})

it('takes no camera from things that have nothing to do with the photo, or from a few', () => {
  expect(cameraAmid(start, things(1))?.sound ?? false).toBe(false)
  expect(cameraAmid(start, things(0).slice(0, 15))?.sound ?? false).toBe(false)
  expect(cameraAmid(start, [])).toBeNull()
})
