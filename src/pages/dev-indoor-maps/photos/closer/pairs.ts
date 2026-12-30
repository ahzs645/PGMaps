/** The points that two photos share, and whether the two cameras agree with them. No DOM. */
import type { ImageMatch, OverlapCamera } from '@/lib/photoMatching/photoOverlap'
import { localOffset, projectToPhoto } from '@/lib/photoMatching/photoPose'
import { pixelRay } from '@/lib/photoMatching/skylineAlign'
import { median } from '@/lib/median'
import { cameraFromEye } from '../../campusPhoto'
import { spot } from '../../campusShot'
import type { PhotoCamera } from '../library'
import type { Place } from '../walks'

export interface Size {
  width: number
  height: number
}
/** Strongest first, in the pixels that the matcher read each photo at. */
export interface PairPoints {
  matches: readonly ImageMatch[]
  sizes: readonly [Size, Size]
}
export const pairKey = (a: string, b: string) => (a < b ? `${a} ${b}` : `${b} ${a}`)
/** The same with the second photo first. */
export const turnedOver = ({ matches, sizes: [a, b] }: PairPoints): PairPoints => ({
  matches: matches.map(([p, q]): ImageMatch => [q, p]),
  sizes: [b, a],
})
/** What two photos share, `a` first, from what was kept by `pairKey`. */
export function pairOf(pairs: ReadonlyMap<string, PairPoints>, a: string, b: string) {
  const kept = pairs.get(pairKey(a, b))
  return kept && (a < b ? kept : turnedOver(kept))
}

type Vec = readonly [number, number, number]
const DEGREES = 180 / Math.PI
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const NO_TAGS = { position: null, heading: null, fov: null, takenAt: null, camera: null, altitudeMeters: null }
export const viewOf = (camera: PhotoCamera, size: Size): OverlapCamera =>
  cameraFromEye({ ...size, exif: NO_TAGS }, spot(camera), camera)

/** Closer together than this, metres, two photos are as good as taken from one place. */
const ONE_PLACE = 0.25
/** Degrees within which the cameras agree with a point: what a camera worked out with care is out by, and some more. */
export const AGREES = 1

/**
 * How far each shared point is from where the two cameras allow it, degrees. The place in space of a point is not
 * known, only that its two lines of sight must meet: so it is how far the second one passes beside the first.
 */
export function pointsOff({ matches, sizes }: PairPoints, a: PhotoCamera, b: PhotoCamera): number[] {
  const [one, other] = [viewOf(a, sizes[0]), viewOf(b, sizes[1])]
  const between = localOffset(one, other.lng, other.lat, other.altitudeMeters)
  const apart = Math.hypot(...between)
  return matches.map(([p, q]) => {
    const [mine, theirs] = [pixelRay(one, one, ...p), pixelRay(other, other, ...q)]
    if (apart < ONE_PLACE) return Math.acos(Math.min(1, dot(mine, theirs))) * DEGREES
    const across = cross(between, mine)
    const size = Math.hypot(...across)
    // Straight at the other camera, every line of sight meets it.
    if (size < apart * 1e-4) return 0
    return Math.abs(Math.asin(Math.min(1, Math.max(-1, dot(across, theirs) / size)))) * DEGREES
  })
}

/** Something whose place is known, where the photo shows it: shares of the photo from its left and top. */
export interface KnownPoint {
  x: number
  y: number
  at: Place & { elevation: number }
}
/** The same with where the camera puts it. */
export interface PointError {
  x: number
  y: number
  toX: number
  toY: number
  /** Degrees between the two. */
  off: number
}
/** What a camera is out by at each known point. One that it does not have before it is left out. */
export function pointErrors(view: OverlapCamera, points: readonly KnownPoint[]): PointError[] {
  return points.flatMap(({ x, y, at }) => {
    const there = projectToPhoto(view, at.lng, at.lat, at.elevation)
    if (!there) return []
    const [mine, camera] = [
      pixelRay(view, view, x * view.width, y * view.height),
      pixelRay(view, view, there.x, there.y),
    ]
    const off = Math.acos(Math.min(1, dot(mine, camera))) * DEGREES
    return [{ x, y, toX: there.x / view.width, toY: there.y / view.height, off }]
  })
}
export const middle = (off: readonly number[]) => median(off) ?? undefined

const mix = (a: number, b: number, share: number) => a + (b - a) * share
/** A camera on its way from one to another, turning the short way round. */
export function cameraBetween(from: PhotoCamera, to: PhotoCamera, share: number): PhotoCamera {
  if (share >= 1) return to
  const turn = ((to.bearing - from.bearing + 540) % 360) - 180
  return {
    ...to,
    lng: mix(from.lng, to.lng, share),
    lat: mix(from.lat, to.lat, share),
    altitudeMeters: mix(from.altitudeMeters, to.altitudeMeters, share),
    bearing: (from.bearing + turn * share + 360) % 360,
    pitch: mix(from.pitch, to.pitch, share),
    roll: mix(from.roll, to.roll, share),
    hfov: mix(from.hfov, to.hfov, share),
  }
}
