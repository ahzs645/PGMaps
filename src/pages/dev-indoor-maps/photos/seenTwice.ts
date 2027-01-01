/**
 * Where the things in a photo are, from photos whose cameras are known: what two of them show from different places is
 * where the two lines of sight meet. It stands in for the campus model where that has nothing to say, as indoors. No DOM.
 */
import { transferCamera, type ImageMatch, type OverlapCamera } from '@/lib/photoMatching/photoOverlap'
import { localOffset, projectToPhoto } from '@/lib/photoMatching/photoPose'
import { pixelRay } from '@/lib/photoMatching/skylineAlign'
import { photoFrame } from '../campusPhoto'

/** Two lines that are nearly one meet anywhere along it. */
const LEAST_ANGLE = 1.5
/** How far from each photo's own point the meeting place may fall, and how close a point must be to one that is known: shares of the photo's width. */
const OFF = 0.007
const SAME = 0.006

type Pixel = [number, number]
type Place = { lng: number; lat: number; elevation: number }
type Vec = [number, number, number]
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** Looks up points of `one` that others show too. Each of `others` has what it shares with it: its pixel, then theirs. */
export function seenTwice(
  one: OverlapCamera,
  others: readonly { camera: OverlapCamera; matches: readonly ImageMatch[] }[],
): { points: number; lookup: (pixel: Pixel) => Place | null } {
  const frame = photoFrame({ lng: one.lng, lat: one.lat })
  const known: { pixel: Pixel; at: Place; angle: number }[] = []
  for (const { camera, matches } of others) {
    const between = localOffset(one, camera.lng, camera.lat, camera.altitudeMeters) as Vec
    for (const [pixel, theirs] of matches) {
      const a = pixelRay(one, one, ...pixel) as Vec
      const b = pixelRay(camera, camera, ...theirs) as Vec
      const c = dot(a, b)
      const angle = (Math.acos(Math.min(1, Math.max(-1, c))) * 180) / Math.PI
      if (angle < LEAST_ANGLE) continue
      const along = (dot(between, a) - c * dot(between, b)) / (1 - c * c)
      const back = (c * dot(between, a) - dot(between, b)) / (1 - c * c)
      if (along <= 0 || back <= 0) continue
      const [east, north, up] = a.map((v, i) => (v * along + between[i] + b[i] * back) / 2)
      const at = frame.at(east, one.altitudeMeters + up, -north)
      const falls = (view: OverlapCamera, [x, y]: Pixel) => {
        const there = projectToPhoto(view, at.lng, at.lat, at.elevation)
        return !!there && Math.hypot(there.x - x, there.y - y) <= OFF * view.width
      }
      if (falls(one, pixel) && falls(camera, theirs)) known.push({ pixel, at, angle })
    }
  }
  return {
    points: known.length,
    lookup([x, y]) {
      // Of the same point seen by several, the one seen from furthest apart is known best.
      const near = known.filter(({ pixel }) => Math.hypot(pixel[0] - x, pixel[1] - y) <= SAME * one.width)
      return near.length ? near.reduce((best, next) => (next.angle > best.angle ? next : best)).at : null
    },
  }
}

/** A thing whose place is known, where a photo shows it. */
export interface Seen {
  pixel: Pixel
  at: Place
}
/** The parts of a photo that `transferCamera` takes one thing of each from. */
const CELLS = [20, 15] as const
/**
 * The camera that sees things where a photo shows them, from one near it, and how many of them agree. The things can come
 * from several photos, those of the surest photo first. Null unless those left out of the fit land where they should too.
 */
export function cameraFrom(
  start: OverlapCamera,
  seen: readonly Seen[],
): { camera: OverlapCamera; agree: number } | null {
  const [across, down] = CELLS
  // The first thing in each part of the picture, wherever in the list it is: the first few hundred could all be of one
  // photo and one corner. Each then has a cell of its own, as it is the photo asked about that must have them well spread.
  const parts = new Map<number, Seen>()
  for (const one of seen) {
    const [x, y] = [Math.floor((one.pixel[0] / start.width) * across), Math.floor((one.pixel[1] / start.height) * down)]
    if (x >= 0 && y >= 0 && x < across && y < down && !parts.has(x + y * across)) parts.set(x + y * across, one)
  }
  const some = [...parts.values()]
  const fit = transferCamera(
    { ...start, width: across, height: down },
    start,
    (_, [x, y]) => some[Math.floor(x) + Math.floor(y) * across].at,
    some.map(({ pixel }, i): ImageMatch => [[(i % across) + 0.5, Math.floor(i / across) + 0.5], pixel]),
    'nearby',
  )
  return fit.status === 'candidate' && fit.pose ? { camera: fit.pose, agree: fit.inliers } : null
}
