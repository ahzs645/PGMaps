/**
 * Faults as sloping sheets: a line on the ground, and how far it moves sideways for each metre down. The slope comes
 * from the source, from cross sections, or from how the mapped line bends over hills and valleys; without any of these
 * a fault is taken as upright. Free of DOM access. Rules in docs/drillhole-explorer.md ("Faults").
 */
import { eastOf, fromMiddle, southOf, type Frame, type Point, type Slice } from './geometry'
import type { LayerModel } from './layers'
import type { Barrier } from './spread'

const RADIANS = Math.PI / 180

export interface Slope {
  /** Degrees below level. */
  dip: number
  /** The compass bearing it goes down towards. */
  toward: number
  /** Degrees the dip may be out by; NaN where the source does not say. */
  off: number
  how: 'given' | 'sections' | 'trace'
}

export interface Fault {
  /** Empty where the source gives none. The Province's map never does. */
  name: string
  /** What the source calls it, such as "Thrust". */
  kind: string
  /** Pieces of its line on the ground, each with the ground's level. */
  pieces: { at: Barrier; up: number }[]
  /** Null is taken as upright. */
  slope: Slope | null
}

/** Metres east and south it moves for each metre down. */
export function leanOf(slope: Slope | null): [east: number, south: number] {
  if (!slope) return [0, 0]
  const across = 1 / Math.tan(slope.dip * RADIANS)
  return [across * Math.sin(slope.toward * RADIANS), -across * Math.cos(slope.toward * RADIANS)]
}

/** Where faults are at a level, as lines nothing is carried across. */
export const barriersAt = (faults: readonly Fault[], level: number): Barrier[] =>
  faults.flatMap(({ pieces, slope }) => {
    const [east, south] = leanOf(slope)
    return pieces.map(({ at: [ax, ay, bx, by], up }): Barrier => {
      const down = up - level
      return [ax + east * down, ay + south * down, bx + east * down, by + south * down]
    })
  })

type Feature = { geometry: { type: string; coordinates?: unknown } | null; properties: Record<string, unknown> | null }
type Line = [number, number][]
type GroundAt = (east: number, south: number) => number

/** Shallower than this is no use as a sheet: it would run off the picture. */
const SHALLOWEST = 5
/** A mapped line is at best this near its true place. */
const MAP_ERROR_M = 75
/** Points this near each other on a mapped line were drawn as one stroke, and count once. */
const STROKE_M = 500
const SAMPLE_M = 100
const LEAST_LENGTH_M = 1000
/** A slope is read only where it stands this many of its own errors clear of upright. */
const CLEAR = 2
/** Dips known this well count as steep where no lean shows. */
const STEEP = 70

const bearingOf = (east: number, south: number) => (Math.atan2(east, -south) / RADIANS + 360) % 360

/**
 * The slope of a fault from its line on the ground: over a hill, a sloping sheet's line bends to the side it slopes
 * away from. A flat plane is fitted to the line, with its distance sideways explained by distance along and by height.
 * Null where the ground is too even to tell.
 */
export function slopeOfTrace(line: readonly Point[]): Slope | null {
  if (line.length < 3) return null
  const [first, last] = [line[0], line[line.length - 1]]
  const length = Math.hypot(last[0] - first[0], last[2] - first[2])
  if (length < LEAST_LENGTH_M) return null
  const [alongEast, alongSouth] = [(last[0] - first[0]) / length, (last[2] - first[2]) / length]
  // To the right of the line as it runs, seen from above with south down the page.
  const [rightEast, rightSouth] = [-alongSouth, alongEast]
  const places = line.map(([x, up, y]) => ({
    along: (x - first[0]) * alongEast + (y - first[2]) * alongSouth,
    right: (x - first[0]) * rightEast + (y - first[2]) * rightSouth,
    up,
  }))
  const mean = (of: (place: (typeof places)[number]) => number) =>
    places.reduce((sum, place) => sum + of(place), 0) / places.length
  const [s0, t0, z0] = [mean((p) => p.along), mean((p) => p.right), mean((p) => p.up)]
  let [ss, zz, sz, st, zt] = [0, 0, 0, 0, 0]
  for (const { along, right, up } of places) {
    const [s, t, z] = [along - s0, right - t0, up - z0]
    ss += s * s
    zz += z * z
    sz += s * z
    st += s * t
    zt += z * t
  }
  const spread = ss * zz - sz * sz
  if (!(spread > 1e-6 * ss * zz) || !ss) return null
  const perUp = (ss * zt - sz * st) / spread
  const perAlong = (zz * st - sz * zt) / spread
  const wander = Math.sqrt(
    mean(({ along, right, up }) => (right - t0 - perAlong * (along - s0) - perUp * (up - z0)) ** 2),
  )
  const strokes = Math.min(places.length, length / STROKE_M)
  if (strokes <= 3) return null
  const error = Math.max(wander, MAP_ERROR_M) / Math.sqrt((strokes - 2) * ((zz - (sz * sz) / ss) / places.length))
  const dipOf = (across: number) => Math.atan(1 / Math.max(1e-6, Math.abs(across))) / RADIANS
  if (Math.abs(perUp) < CLEAR * error) {
    if (dipOf(Math.abs(perUp) + error) < STEEP) return null
    return { dip: 90, toward: 0, off: 90 - dipOf(Math.abs(perUp) + error), how: 'trace' }
  }
  const dip = dipOf(perUp)
  if (dip < SHALLOWEST) return null
  const lean = [-perUp * rightEast, -perUp * rightSouth]
  return {
    dip,
    toward: bearingOf(lean[0], lean[1]),
    off: Math.max(dipOf(Math.abs(perUp) - error) - dip, dip - dipOf(Math.abs(perUp) + error)),
    how: 'trace',
  }
}

const linesOf = (geometry: Feature['geometry']): Line[] =>
  geometry?.type === 'LineString'
    ? [geometry.coordinates as Line]
    : geometry?.type === 'MultiLineString'
      ? (geometry.coordinates as Line[])
      : []

const property = (properties: Feature['properties'], names: readonly string[]) => {
  const key = Object.keys(properties ?? {}).find((each) => names.includes(each.toLowerCase()))
  return key === undefined ? undefined : properties![key]
}
const textOf = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const numberOf = (value: unknown) =>
  typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN

/** Mapped faults in the holes' own metres. `groundAt` lets those without a slope of their own be read from the hills. */
export function faultsOf(features: readonly Feature[], frame: Frame, groundAt: GroundAt | null): Fault[] {
  return features.flatMap(({ geometry, properties }): Fault[] => {
    const lines = linesOf(geometry).map((line) =>
      line.map(([lon, lat]) => [eastOf(frame, lon), southOf(frame, lat)] as const),
    )
    const dip = numberOf(property(properties, ['dip', 'dip_deg']))
    const toward = numberOf(property(properties, ['dip_azimuth', 'dip_dir', 'dip_direction']))
    const given: Slope | null =
      dip >= SHALLOWEST && dip <= 90 && (toward >= 0 || dip === 90)
        ? { dip, toward: toward >= 0 ? toward % 360 : 0, off: NaN, how: 'given' }
        : null
    const name = textOf(property(properties, ['name', 'fault_name']))
    const kind = textOf(property(properties, ['fault_type', 'type', 'kind']))
    return lines
      .filter((line) => line.length > 1)
      .map((line) => ({
        name,
        kind,
        slope: given ?? (groundAt && slopeOfTrace(overGround(line, groundAt))),
        pieces: line.slice(1).map(([bx, by], index) => {
          const [ax, ay] = line[index]
          const up = groundAt?.((ax + bx) / 2, (ay + by) / 2) ?? NaN
          return { at: [ax, ay, bx, by] as const, up: Number.isNaN(up) ? 0 : up }
        }),
      }))
  })
}

/** A line's points every so often, with their heights: the longest stretch of it that the ground is known under. */
function overGround(line: readonly (readonly [number, number])[], groundAt: GroundAt): Point[] {
  let [best, run]: [Point[], Point[]] = [[], []]
  for (let index = 1; index < line.length; index++) {
    const [[ax, ay], [bx, by]] = [line[index - 1], line[index]]
    const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / SAMPLE_M))
    for (let step = index === 1 ? 0 : 1; step <= count; step++) {
      const [x, y] = [ax + ((bx - ax) * step) / count, ay + ((by - ay) * step) / count]
      const up = groundAt(x, y)
      if (Number.isNaN(up)) run = []
      else run.push([x, up, y])
      if (run.length > best.length) best = run
    }
  }
  return best
}

export interface FaultSheet {
  fault: Fault
  /** Four corners for each piece: its two ends on top, then the same below. */
  corners: Float32Array
}

/** Each fault's sheet through a model, from the ground to the model's lowest; those that miss it are left out. */
export function faultSheets(model: LayerModel, faults: readonly Fault[]): FaultSheet[] {
  const { east, south, step, columns, rows, layers } = model
  const lowest = layers.reduce(
    (low, { base }) => base.reduce((least, up) => (Number.isNaN(up) ? least : Math.min(least, up)), low),
    Infinity,
  )
  if (!Number.isFinite(lowest)) return []
  /** The highest drawn at a place, or null outside the layers. */
  const topAt = (x: number, y: number) => {
    const [column, row] = [Math.round((x - east) / step), Math.round((y - south) / step)]
    if (column < 0 || row < 0 || column >= columns || row >= rows) return null
    const node = row * columns + column
    const high = layers.reduce(
      (most, { top }) => (Number.isNaN(top[node]) ? most : Math.max(most, top[node])),
      -Infinity,
    )
    return Number.isFinite(high) ? high : null
  }
  const reaches = (lean: [number, number], box: number[], up: number) => {
    const [x, y] = [lean[0] * (up - lowest), lean[1] * (up - lowest)]
    return (
      Math.max(box[1], box[1] + x) >= east &&
      Math.min(box[0], box[0] + x) <= east + columns * step &&
      Math.max(box[3], box[3] + y) >= south &&
      Math.min(box[2], box[2] + y) <= south + rows * step
    )
  }
  return faults.flatMap((fault) => {
    const lean = leanOf(fault.slope)
    const corners: number[] = []
    for (const {
      at: [ax, ay, bx, by],
      up,
    } of fault.pieces) {
      if (!reaches(lean, [Math.min(ax, bx), Math.max(ax, bx), Math.min(ay, by), Math.max(ay, by)], up)) continue
      const pieces = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step))
      const end = (piece: number) => {
        const [x, y] = [ax + ((bx - ax) * piece) / pieces, ay + ((by - ay) * piece) / pieces]
        const high = topAt(x, y)
        // A sheet that meets the layers only at depth is drawn from where it comes in.
        const meets = (level: number) => topAt(x + lean[0] * (up - level), y + lean[1] * (up - level)) !== null
        const from = high ?? [0.75, 0.5, 0.25, 0].map((share) => lowest + (up - lowest) * share).find(meets)
        return from === undefined ? null : { x, y, from }
      }
      for (let piece = 0; piece < pieces; piece++) {
        const [a, b] = [end(piece), end(piece + 1)]
        if (!a || !b) continue
        const at = ({ x, y }: { x: number; y: number }, level: number) => [
          x + lean[0] * (up - level),
          level,
          y + lean[1] * (up - level),
        ]
        corners.push(...at(a, a.from), ...at(b, b.from), ...at(a, lowest), ...at(b, lowest))
      }
    }
    return corners.length ? [{ fault, corners: Float32Array.from(corners) }] : []
  })
}

/** Where a slice cuts a sheet, as pairs of points. */
export function sheetCut({ corners }: FaultSheet, slice: Slice): number[] {
  const points: number[] = []
  const corner = (at: number): Point => [corners[at], corners[at + 1], corners[at + 2]]
  const between = (a: Point, b: Point): Point | null => {
    const [from, to] = [fromMiddle(slice, a), fromMiddle(slice, b)]
    if (from > 0 === to > 0) return null
    const share = from / (from - to)
    return [0, 1, 2].map((axis) => a[axis] + (b[axis] - a[axis]) * share) as unknown as Point
  }
  for (let at = 0; at < corners.length; at += 12) {
    const [a, b, c, d] = [corner(at), corner(at + 3), corner(at + 6), corner(at + 9)]
    const met = [between(a, b), between(b, d), between(d, c), between(c, a)].filter((point) => point !== null)
    if (met.length === 2) points.push(...met[0], ...met[1])
  }
  return points
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
/** "slopes about 35° south-west", or "upright". */
export function slopeWords(slope: Slope | null): string {
  if (!slope) return 'taken as upright'
  if (slope.dip >= 85) return 'close to upright'
  const off = Number.isNaN(slope.off) ? '' : ` ± ${Math.max(1, Math.round(slope.off))}°`
  return `slopes ${Math.round(slope.dip)}°${off} to the ${COMPASS[Math.round(slope.toward / 45) % 8]}`
}
