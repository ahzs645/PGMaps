/**
 * Where a road's built footprint, not only its centreline, reaches into areas. Each interval between
 * two calculated stations is a strip from the left edge of the footprint to the right one (clearing,
 * catch point or the running surface, whichever is widest: `footprintHalfWidth`), so batters, ditches and clearing that reach an area are found,
 * and so is an area narrower than the station spacing that the strip passes over. A station whose
 * section did not close has no known edge: the interval on either side of it is untested, and is
 * reported as such only where an area lies within the section's reach of its centreline. Free of DOM
 * and network access. Guide: docs/forestry-road-design/review-and-standards.md.
 */
import { offsetCoordinate } from './engine'
import type { Coordinate } from './types'

/** What the check reads from each calculated station. Offsets are positive distances from the centreline. */
export interface FootprintStation {
  chainage: number
  coordinate: Coordinate
  /** Degrees clockwise from north, up-station. */
  bearing: number
  leftWidth: number
  rightWidth: number
  leftClearingM?: number
  rightClearingM?: number
  leftDaylightM: number | null
  rightDaylightM: number | null
  complete: boolean
}

export interface FootprintArea {
  id: string
  name: string
  /** Outer ring then holes, longitude/latitude, as GeoJSON polygons hold them. */
  rings: readonly (readonly GeoJSON.Position[])[]
}

export interface FootprintHit {
  areaId: string
  name: string
  /** Chainage range of the intervals whose footprint reaches the area. */
  start: number
  end: number
}

export interface FootprintReach {
  hits: FootprintHit[]
  /** Intervals with no known footprint whose centreline passes within `reachM` of an area's box. */
  untested: { areaId: string; name: string; start: number; end: number }[]
}

type XY = [number, number]

/**
 * How far one side of a station's footprint reaches from the centreline: the widest of the running
 * surface, the catch point and the clearing edge. The connector checks (`connectorChecks.ts`) read the
 * same width, with their own clearing allowance added, so the two never disagree about the footprint.
 */
export function footprintHalfWidth(
  station: Pick<
    FootprintStation,
    'leftWidth' | 'rightWidth' | 'leftDaylightM' | 'rightDaylightM' | 'leftClearingM' | 'rightClearingM'
  >,
  side: 'left' | 'right',
): number {
  return Math.max(
    side === 'left' ? station.leftWidth : station.rightWidth,
    Math.abs((side === 'left' ? station.leftDaylightM : station.rightDaylightM) ?? 0),
    (side === 'left' ? station.leftClearingM : station.rightClearingM) ?? 0,
  )
}

/** Both sides, or null where the section did not close and the footprint has no known edge. */
function sideWidths(s: FootprintStation): [number, number] | null {
  if (!s.complete || s.leftDaylightM === null || s.rightDaylightM === null) return null
  const widths: [number, number] = [footprintHalfWidth(s, 'left'), footprintHalfWidth(s, 'right')]
  return widths.every(Number.isFinite) ? widths : null
}

/** The convex hull of a strip's corners, closed, or empty when they are degenerate (monotone chain). */
export function convexHull(points: XY[]): XY[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (a: XY, b: XY, c: XY) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const half = (items: XY[]) => {
    const out: XY[] = []
    for (const point of items) {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], point) <= 1e-10) out.pop()
      out.push(point)
    }
    return out
  }
  const lower = half(sorted),
    upper = half([...sorted].reverse())
  const ring = [...lower.slice(0, -1), ...upper.slice(0, -1)]
  return ring.length >= 3 ? [...ring, ring[0]] : []
}

const crossProduct = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

function segmentsTouch(a: XY, b: XY, c: XY, d: XY): boolean {
  const d1 = crossProduct(c, d, a),
    d2 = crossProduct(c, d, b),
    d3 = crossProduct(a, b, c),
    d4 = crossProduct(a, b, d)
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true
  const on = (p: XY, q: XY, r: XY) =>
    Math.min(p[0], q[0]) <= r[0] &&
    r[0] <= Math.max(p[0], q[0]) &&
    Math.min(p[1], q[1]) <= r[1] &&
    r[1] <= Math.max(p[1], q[1])
  return (
    (d1 === 0 && on(c, d, a)) || (d2 === 0 && on(c, d, b)) || (d3 === 0 && on(a, b, c)) || (d4 === 0 && on(a, b, d))
  )
}

function ringContains(ring: readonly XY[], p: XY): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i],
      [xj, yj] = ring[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

type Box = [number, number, number, number]
const boxOf = (points: readonly XY[]): Box => {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  for (const [x, y] of points) {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  return [x0, y0, x1, y1]
}
const boxesMeet = (a: Box, b: Box, margin = 0) =>
  a[0] - margin <= b[2] && b[0] - margin <= a[2] && a[1] - margin <= b[3] && b[1] - margin <= a[3]

/** Whether a strip (a closed quadrilateral) and a polygon with holes share any ground. */
function stripMeetsPolygon(strip: readonly XY[], rings: readonly (readonly XY[])[]): boolean {
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
      for (let k = 0; k < strip.length; k++)
        if (segmentsTouch(strip[k], strip[(k + 1) % strip.length], ring[j], ring[i])) return true
  // No edges cross: one lies wholly inside the other, or they are apart.
  const inPolygon = (p: XY) => ringContains(rings[0], p) && !rings.slice(1).some((hole) => ringContains(hole, p))
  if (strip.some(inPolygon)) return true
  return rings[0].some((p) => ringContains(strip, p))
}

/**
 * Every area the footprint reaches, by chainage range, and the stretches near an area where the
 * footprint could not be built. `reachM` is how far a section can reach from the centreline (the
 * project's section half-width): only an untested interval within it of an area is reported.
 */
export function footprintReach(
  stations: readonly FootprintStation[],
  areas: readonly FootprintArea[],
  reachM: number,
): FootprintReach {
  if (stations.length < 2 || !areas.length) return { hits: [], untested: [] }
  // A local metric plane round the first station: a planning screen, well inside a metre over a road.
  const [lng0, lat0] = stations[0].coordinate
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180),
    ky = 110_540
  const plane = (p: readonly number[]): XY => [(p[0] - lng0) * kx, (p[1] - lat0) * ky]
  const projected = areas
    .filter((area) => area.rings.length && area.rings[0].length >= 3)
    .map((area) => {
      const rings = area.rings.map((ring) => ring.map(plane))
      return { area, rings, box: boxOf(rings[0]) }
    })
  const edges = stations.map((s) => {
    const widths = sideWidths(s)
    if (!widths) return null
    return [
      plane(offsetCoordinate(s.coordinate, s.bearing - 90, widths[0])),
      plane(offsetCoordinate(s.coordinate, s.bearing + 90, widths[1])),
    ] as const
  })
  const hits = new Map<string, FootprintHit[]>()
  const untested = new Map<string, FootprintHit[]>()
  const extend = (into: Map<string, FootprintHit[]>, area: FootprintArea, start: number, end: number) => {
    const list = into.get(area.id) ?? []
    const last = list.at(-1)
    if (last && last.end >= start - 1e-6) last.end = end
    else list.push({ areaId: area.id, name: area.name, start, end })
    into.set(area.id, list)
  }
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1],
      b = stations[i]
    const ea = edges[i - 1],
      eb = edges[i]
    if (ea && eb) {
      // Convex, as the connector checks build it: on a curve the four corners can fold.
      const hull = convexHull([ea[0], ea[1], eb[1], eb[0]])
      if (!hull.length) continue
      const strip = hull.slice(0, -1)
      const box = boxOf(strip)
      for (const { area, rings, box: areaBox } of projected)
        if (boxesMeet(box, areaBox) && stripMeetsPolygon(strip, rings)) extend(hits, area, a.chainage, b.chainage)
    } else {
      const box = boxOf([plane(a.coordinate), plane(b.coordinate)])
      for (const { area, box: areaBox } of projected)
        if (boxesMeet(box, areaBox, reachM)) extend(untested, area, a.chainage, b.chainage)
    }
  }
  return { hits: [...hits.values()].flat(), untested: [...untested.values()].flat() }
}
