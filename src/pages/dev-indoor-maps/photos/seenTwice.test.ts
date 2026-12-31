import { expect, it } from 'vitest'
import type { ImageMatch, OverlapCamera } from '@/lib/photoMatching/photoOverlap'
import { projectToPhoto } from '@/lib/photoMatching/photoPose'
import { photoFrame } from '../campusPhoto'
import { cameraFrom, seenTwice } from './seenTwice'

const origin = { lng: -122.8138, lat: 53.8922 }
const frame = photoFrame(origin)
/** A photo taken `x` metres east and `z` metres south of the origin, looking about north. */
const camera = (x: number, z: number, bearing: number): OverlapCamera => {
  const { lng, lat } = frame.at(x, 762, z)
  const hfov = 60
  const focalPx = 180 / Math.tan((hfov * Math.PI) / 360)
  return {
    lng,
    lat,
    altitudeMeters: 762,
    bearing,
    pitch: 2,
    roll: 1,
    width: 360,
    height: 480,
    focalPx,
    hfov,
    k1: 0,
    k2: 0,
  }
}
// Things on the walls and floor of a room 6 m deep.
const things = Array.from({ length: 240 }, (_, i) =>
  frame.at(((i * 37) % 60) / 10 - 3, 760.5 + ((i * 53) % 30) / 10, -3 - ((i * 29) % 40) / 10),
)
const both = (a: OverlapCamera, b: OverlapCamera): ImageMatch[] =>
  things.flatMap(({ lng, lat, elevation }) => {
    const [p, q] = [a, b].map((one) => projectToPhoto(one, lng, lat, elevation))
    const inside = (at: typeof p) => !!at && at.x > 0 && at.x < 360 && at.y > 0 && at.y < 480
    return p && q && inside(p) && inside(q)
      ? [
          [
            [p.x, p.y],
            [q.x, q.y],
          ] as ImageMatch,
        ]
      : []
  })

it('gives a photo its camera from two whose cameras are known, with no model', () => {
  const [one, other, asked] = [camera(0, 0, 0), camera(1.2, 0.2, -6), camera(-0.7, 0.9, 5)]
  const { lookup, points } = seenTwice(one, [{ camera: other, matches: both(one, other) }])
  expect(points).toBeGreaterThan(40)
  const start = {
    ...asked,
    lng: one.lng,
    lat: one.lat,
    altitudeMeters: one.altitudeMeters,
    bearing: 0,
    pitch: 2,
    roll: 1,
  }
  const seen = both(one, asked).flatMap(([theirs, pixel]) => {
    const at = lookup(theirs)
    return at ? [{ pixel, at }] : []
  })
  const pose = cameraFrom(start, seen)?.camera
  const [x, , z] = frame.point({ ...pose!, elevation: pose!.altitudeMeters })
  expect(Math.hypot(x + 0.7, z - 0.9)).toBeLessThan(0.05)
  expect(pose!.bearing).toBeCloseTo(5, 0)
})

it('uses what every photo shares, however much the first one has in one corner', () => {
  const asked = camera(-0.7, 0.9, 5)
  const seen = things.flatMap((at) => {
    const p = projectToPhoto(asked, at.lng, at.lat, at.elevation)
    return p && p.x > 0 && p.x < 360 && p.y > 0 && p.y < 480 ? [{ pixel: [p.x, p.y] as [number, number], at }] : []
  })
  // More than a camera was once worked out from, all in one place of the picture.
  const corner = Array.from({ length: 400 }, () => seen[0])
  const fit = cameraFrom({ ...camera(0, 0, 0) }, [...corner, ...seen])
  const [x, , z] = frame.point({ ...fit!.camera, elevation: fit!.camera.altitudeMeters })
  expect(Math.hypot(x + 0.7, z - 0.9)).toBeLessThan(0.05)
  expect(fit!.agree).toBeGreaterThan(40)
})

it('gives no camera where the points do not agree', () => {
  const [one, asked] = [camera(0, 0, 0), camera(-0.7, 0.9, 5)]
  const seen = both(one, asked).map(([, pixel], i) => ({ pixel, at: things[(i * 7) % things.length] }))
  expect(cameraFrom(one, seen)).toBeNull()
})

it('says nothing of points two photos show from the same place, or that do not meet', () => {
  const one = camera(0, 0, 0)
  const turned = camera(0, 0, 8)
  expect(seenTwice(one, [{ camera: turned, matches: both(one, turned) }]).points).toBe(0)
  const other = camera(1.2, 0.2, -6)
  const wrong = both(one, other).map(([p, [x, y]]): ImageMatch => [p, [x, y + 40]])
  expect(seenTwice(one, [{ camera: other, matches: wrong }]).points).toBe(0)
})
