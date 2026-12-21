/**
 * Measuring a route: lengths along a line of `[longitude, latitude]` positions, the point at a
 * distance, even samples along it, bearings and a local metric frame. Distances are great-circle
 * metres (the toolkit's `distanceKm`), so every route tool, on the web and in PGMaps Field, measures
 * a line the same way.
 *
 * DOM-free and Hermes-safe (`docs/route-tools.md`).
 */
import { distanceKm } from '@pgmaps/geo-toolkit/calculations/geo'

export type LngLat = [number, number]

const RADIANS = Math.PI / 180
const METRES_PER_DEGREE = (6371008.8 * Math.PI) / 180

/** Great-circle metres between two positions. */
export function segmentMetres(a: LngLat, b: LngLat): number {
  return distanceKm(a, b) * 1000
}

/** Distance from the start to each vertex, in metres; the first is 0. */
export function cumulativeMetres(line: readonly LngLat[]): number[] {
  const out: number[] = []
  let total = 0
  for (let i = 0; i < line.length; i++) {
    if (i > 0) total += segmentMetres(line[i - 1], line[i])
    out.push(total)
  }
  return out
}

export function lineMetres(line: readonly LngLat[]): number {
  let total = 0
  for (let i = 1; i < line.length; i++) total += segmentMetres(line[i - 1], line[i])
  return total
}

/** The point `metres` along the line (clamped to its ends), interpolated in degrees within a segment. */
export function pointAtMetres(line: readonly LngLat[], cumulative: readonly number[], metres: number): LngLat {
  if (line.length === 0) throw new RangeError('An empty line has no points')
  const total = cumulative[cumulative.length - 1] ?? 0
  const at = Math.min(total, Math.max(0, Number.isFinite(metres) ? metres : 0))
  let lo = 0
  let hi = line.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1
    if (cumulative[mid] <= at) lo = mid
    else hi = mid
  }
  const a = line[lo]
  const b = line[hi]
  const span = cumulative[hi] - cumulative[lo]
  const t = span > 0 ? (at - cumulative[lo]) / span : 0
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

/** The point a share (0 to 1) of the way along the line. */
export function pointAtFraction(line: readonly LngLat[], fraction: number): LngLat {
  const cumulative = cumulativeMetres(line)
  return pointAtMetres(line, cumulative, (cumulative[cumulative.length - 1] ?? 0) * fraction)
}

export interface LineSamples {
  points: LngLat[]
  /** Metres from the start of each point; the last is the line's length. */
  distances: number[]
}

/**
 * Points every `spacingMetres` along the line, both ends included. When that would exceed
 * `maxSamples`, the spacing widens so the count fits: a 40 km route at 30 m spacing would ask for
 * 1,334 elevations, which no backend should be made to answer for a chart 300 pixels wide.
 */
export function sampleAlong(line: readonly LngLat[], spacingMetres: number, maxSamples = 500): LineSamples {
  if (line.length === 0) return { points: [], distances: [] }
  const cumulative = cumulativeMetres(line)
  const total = cumulative[cumulative.length - 1]
  if (!(total > 0)) return { points: [line[0]], distances: [0] }
  const spacing = Math.max(1, Number.isFinite(spacingMetres) && spacingMetres > 0 ? spacingMetres : 30)
  const intervals = Math.max(1, Math.min(Math.max(1, Math.floor(maxSamples) - 1), Math.ceil(total / spacing)))
  const points: LngLat[] = []
  const distances: number[] = []
  for (let i = 0; i <= intervals; i++) {
    const at = (total * i) / intervals
    points.push(pointAtMetres(line, cumulative, at))
    distances.push(at)
  }
  return { points, distances }
}

/** Initial great-circle bearing from `a` to `b`, degrees clockwise from north in [0, 360). */
export function bearingDegrees(a: LngLat, b: LngLat): number {
  const phi1 = a[1] * RADIANS
  const phi2 = b[1] * RADIANS
  const dLambda = (b[0] - a[0]) * RADIANS
  const y = Math.sin(dLambda) * Math.cos(phi2)
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda)
  const degrees = Math.atan2(y, x) / RADIANS
  return (degrees + 360) % 360
}

/**
 * A flat frame in metres around `origin` (east, north), good to a few centimetres across the tens
 * of kilometres a route covers. Projections onto segments are done here, never in degrees.
 */
export interface LocalFrame {
  origin: LngLat
  toXY(point: LngLat): [number, number]
  toLngLat(x: number, y: number): LngLat
}

export function localFrame(origin: LngLat): LocalFrame {
  const dy = METRES_PER_DEGREE
  const dx = dy * Math.cos(origin[1] * RADIANS)
  return {
    origin,
    toXY: (point) => [(point[0] - origin[0]) * dx, (point[1] - origin[1]) * dy],
    toLngLat: (x, y) => [origin[0] + x / dx, origin[1] + y / dy],
  }
}

/** `[west, south, east, north]` of a line, or null when it is empty. */
export function lineBounds(line: readonly LngLat[]): [number, number, number, number] | null {
  if (!line.length) return null
  let west = Infinity
  let south = Infinity
  let east = -Infinity
  let north = -Infinity
  for (const [x, y] of line) {
    west = Math.min(west, x)
    east = Math.max(east, x)
    south = Math.min(south, y)
    north = Math.max(north, y)
  }
  return [west, south, east, north]
}

/** Ground metres per screen pixel at a latitude and MapLibre zoom (512-pixel tiles). */
export function metresPerPixel(latitude: number, zoom: number, tileSize = 512): number {
  return (40075016.686 * Math.cos(latitude * RADIANS)) / (tileSize * 2 ** zoom)
}

export function samePoint(a: LngLat | undefined, b: LngLat | undefined): boolean {
  return !!a && !!b && a[0] === b[0] && a[1] === b[1]
}
