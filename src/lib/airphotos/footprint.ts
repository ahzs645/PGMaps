/**
 * The ground a historic air photo covers, estimated from its catalogue record, and where its picture
 * goes on that ground.
 *
 * Ported from the fly R package (https://github.com/NewGraphEnvironment/fly, v0.24.3, MIT,
 * © 2026 New Graph Environment Ltd.; `NOTICE-FLY.md`): `fly_bearing()` (a frame's flight heading from
 * its neighbours on the roll, with the leg-end rule of fly#87), the flat-terrain sizing of
 * `fly_footprint()` (film: 9-inch negative × scale; digital: pixels × ground sample distance from the
 * calibrated camera, never the catalogue's nominal scale), `fly_rectangles()` (the ring rear-left,
 * rear-right, front-right, front-left, rotated clockwise onto the heading, in BC Albers) and
 * `fly_georef_gcps()` (which image corner goes on which ground corner for a quarter-turn rotation).
 * Not ported: the elevation-model sizing (fly measured that the flat-terrain scale understates a
 * footprint's area by a median 14%, up to 26%, on its Upper Bulkley sample), the flying-height checks,
 * the PAT-B camera route and the focal-length inference, which need a DEM or a per-frame file.
 *
 * DOM- and network-free.
 */
import { lngLatToAlbers, albersToLngLat } from '@/lib/geo/bcAlbers'
import { calibrationKey, CAMERA_FORMATS, DIGITAL_ROTATION, ROLL_ROTATIONS, WITHHELD_CALIBRATIONS } from './flyTables'
import type { QuarterTurn } from './flyTables'
import { isFilm, type AirphotoFrame } from './frames'

/** The standard 9-inch (228.6 mm) negative of BC's survey cameras. */
export const NEGATIVE_INCHES = 9
const INCH_M = 0.0254

export type FootprintBasis =
  /** Film, sized from the 9-inch negative and the catalogued scale. */
  | 'film'
  /** Digital, sized from the calibrated camera's pixels and the frame's ground sample distance. */
  | 'digital'
  /** Film or digital with no scale or ground sample distance that reads. */
  | 'no-scale'
  /** A digital camera fly could not corroborate, or one it does not know: never guessed. */
  | 'unknown-camera'
  /** A medium fly has no format for. */
  | 'unknown-format'

export type XY = [number, number]

export interface Footprint {
  frameId: number
  basis: FootprintBasis
  /** Half the width across the flight line, metres; 0 when unsized. */
  halfCross: number
  /** Half the length along the flight line, metres; 0 when unsized. */
  halfAlong: number
  /** Flight heading, degrees clockwise from BC Albers grid north; null when no neighbour gives one (drawn axis-aligned). */
  bearing: number | null
  /** The camera's position, BC Albers. */
  centre: XY
  /** Rear-left, rear-right, front-right, front-left, BC Albers; empty when unsized. */
  ring: XY[]
}

export const isSized = (fp: Footprint) => fp.ring.length === 4

const azimuth = (a: XY, b: XY) => ((((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI) % 360) + 360) % 360
const step = (a: XY, b: XY) => Math.hypot(b[0] - a[0], b[1] - a[1])
const turn = (p: number, q: number) => Math.abs(((((p - q + 180) % 360) + 360) % 360) - 180)

/**
 * Flight headings from neighbouring frames on the same roll (fly's `fly_bearing()`): the step to the
 * next frame, or from the previous one at a line's end, where a forward step more than 1.5 times the
 * backward one (and the backward step continuing the line within 10°) marks the turn to a new line.
 * A zero-length step gives no heading.
 */
export function flightBearings(items: readonly { roll: string; frame: number | null; xy: XY }[]): (number | null)[] {
  const order = items
    .map((_, i) => i)
    .sort((a, b) => {
      const r = items[a].roll < items[b].roll ? -1 : items[a].roll > items[b].roll ? 1 : 0
      return r || (items[a].frame ?? Infinity) - (items[b].frame ?? Infinity)
    })
  const n = order.length
  const at = (i: number) => items[order[i]]
  const adjacent = (a: number, b: number) =>
    at(a).roll === at(b).roll &&
    at(a).frame !== null &&
    at(b).frame !== null &&
    Math.abs(at(b).frame! - at(a).frame!) === 1
  const st = (a: number, b: number) => step(at(a).xy, at(b).xy)
  const az = (a: number, b: number) => azimuth(at(a).xy, at(b).xy)
  const legEnd = (i: number) => {
    if (!(i > 0 && i < n - 1 && adjacent(i, i - 1) && adjacent(i, i + 1))) return false
    const fwd = st(i, i + 1)
    const back = st(i - 1, i)
    if (fwd === 0 && back > 0) return true
    if (!(back > 0 && fwd > 1.5 * back)) return false
    if (i > 1 && adjacent(i - 1, i - 2) && st(i - 2, i - 1) > 0) return turn(az(i - 1, i), az(i - 2, i - 1)) <= 10
    return true
  }
  const out: (number | null)[] = items.map(() => null)
  for (let i = 0; i < n; i++) {
    const forward = i < n - 1 && adjacent(i, i + 1) && !legEnd(i)
    const backward = !forward && i > 0 && adjacent(i, i - 1)
    if (forward) out[order[i]] = st(i, i + 1) === 0 ? null : az(i, i + 1)
    else if (backward) out[order[i]] = st(i - 1, i) === 0 ? null : az(i - 1, i)
  }
  return out
}

/** Half widths across and along the flight, metres, and how they were reached. */
export function frameSize(frame: AirphotoFrame): { basis: FootprintBasis; halfCross: number; halfAlong: number } {
  const none = (basis: FootprintBasis) => ({ basis, halfCross: 0, halfAlong: 0 })
  if (isFilm(frame)) {
    if (!frame.scaleNumber) return none('no-scale')
    const half = (NEGATIVE_INCHES * frame.scaleNumber * INCH_M) / 2
    return { basis: 'film', halfCross: half, halfAlong: half }
  }
  if (!frame.media.startsWith('Digital')) return none('unknown-format')
  const key = calibrationKey(frame.cameraCalibrationUrl)
  const camera = key && !WITHHELD_CALIBRATIONS.includes(key) ? CAMERA_FORMATS[key] : undefined
  if (!camera) return none('unknown-camera')
  if (!frame.gsdCm || frame.gsdCm <= 0) return none('no-scale')
  const gsd = frame.gsdCm / 100
  return { basis: 'digital', halfCross: (camera.pxCross * gsd) / 2, halfAlong: (camera.pxAlong * gsd) / 2 }
}

/** fly's ring, in the rectangle's own frame (+y the heading), rotated clockwise onto the bearing. */
export function rectangle(centre: XY, halfCross: number, halfAlong: number, bearing: number | null): XY[] {
  const local: XY[] = [
    [-halfCross, -halfAlong],
    [halfCross, -halfAlong],
    [halfCross, halfAlong],
    [-halfCross, halfAlong],
  ]
  const b = ((bearing ?? 0) * Math.PI) / 180
  const c = Math.cos(b)
  const s = Math.sin(b)
  return local.map(([x, y]) => [centre[0] + x * c + y * s, centre[1] - x * s + y * c])
}

/** Every frame's footprint; headings come from the frames given, so pass a roll's neighbours with it. */
export function footprints(frames: readonly AirphotoFrame[]): Footprint[] {
  const xy = frames.map((f) => lngLatToAlbers(f.lon, f.lat))
  const bearings = flightBearings(frames.map((f, i) => ({ roll: f.roll, frame: f.frame, xy: xy[i] })))
  return frames.map((f, i) => {
    const { basis, halfCross, halfAlong } = frameSize(f)
    const sized = halfCross > 0 && halfAlong > 0
    return {
      frameId: f.id,
      basis,
      halfCross,
      halfAlong,
      bearing: bearings[i],
      centre: xy[i],
      ring: sized ? rectangle(xy[i], halfCross, halfAlong, bearings[i]) : [],
    }
  })
}

/** Where a BC Albers point sits in a footprint's own frame, as shares of its half widths (|1| is its edge). */
export function placeInFootprint(fp: Footprint, point: XY): { across: number; along: number } | null {
  if (!isSized(fp)) return null
  const b = ((fp.bearing ?? 0) * Math.PI) / 180
  const dx = point[0] - fp.centre[0]
  const dy = point[1] - fp.centre[1]
  // Inverse of `rectangle`'s rotation.
  const x = dx * Math.cos(b) - dy * Math.sin(b)
  const y = dx * Math.sin(b) + dy * Math.cos(b)
  return { across: x / fp.halfCross, along: y / fp.halfAlong }
}

/** The quarter turn from the flight heading to the picture's top edge, where one is known. */
export function knownRotation(frame: AirphotoFrame): { rotation: QuarterTurn; source: 'digital' | 'roll' } | null {
  if (frame.media.startsWith('Digital')) return { rotation: DIGITAL_ROTATION, source: 'digital' }
  const r = ROLL_ROTATIONS[frame.roll]
  return r === undefined ? null : { rotation: r, source: 'roll' }
}

/**
 * The ground corners, BC Albers, of the picture's top-left, top-right, bottom-right and bottom-left
 * pixels for a quarter-turn rotation (fly's `fly_georef_gcps()`): at 0 the picture's top points along
 * the heading, and each quarter turn moves it a quarter clockwise.
 */
export function imageCorners(fp: Footprint, rotation: QuarterTurn): XY[] {
  if (!isSized(fp)) return []
  const base = [fp.ring[3], fp.ring[2], fp.ring[1], fp.ring[0]]
  const shift = rotation / 90
  return [0, 1, 2, 3].map((k) => base[(k + shift) % 4])
}

/** The same corners in WGS84, the order a MapLibre image source takes. */
export function imageCornersLngLat(fp: Footprint, rotation: QuarterTurn): [XY, XY, XY, XY] | null {
  const c = imageCorners(fp, rotation)
  return c.length === 4 ? (c.map(([x, y]) => albersToLngLat(x, y)) as [XY, XY, XY, XY]) : null
}

/** Where a BC Albers point falls in the picture, as shares of its width and height from the top left. */
export function pointInImage(fp: Footprint, rotation: QuarterTurn, point: XY): { u: number; v: number } | null {
  const c = imageCorners(fp, rotation)
  if (c.length !== 4) return null
  const [tl, tr, , bl] = c
  const ax = tr[0] - tl[0]
  const ay = tr[1] - tl[1]
  const bx = bl[0] - tl[0]
  const by = bl[1] - tl[1]
  const det = ax * by - ay * bx
  if (!det) return null
  const px = point[0] - tl[0]
  const py = point[1] - tl[1]
  return { u: (px * by - py * bx) / det, v: (ax * py - ay * px) / det }
}

export const ringLngLat = (fp: Footprint): XY[] => fp.ring.map(([x, y]) => albersToLngLat(x, y))
