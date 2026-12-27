/** Measures and simplification for library geometry. Pure; no DOM, runs on Hermes. */
import { haversineKm } from '../geo'
import type { LibraryGeometry, Position } from './model'

export type Bounds = [west: number, south: number, east: number, north: number]

export function geometryPositions(geometry: LibraryGeometry | null): Position[] {
  if (!geometry) return []
  if (geometry.type === 'Point') return [geometry.coordinates]
  if (geometry.type === 'LineString') return geometry.coordinates
  return geometry.coordinates.flat()
}

export function geometryBounds(geometry: LibraryGeometry | null): Bounds | null {
  const positions = geometryPositions(geometry)
  if (!positions.length) return null
  let west = Infinity
  let south = Infinity
  let east = -Infinity
  let north = -Infinity
  for (const [lng, lat] of positions) {
    west = Math.min(west, lng)
    east = Math.max(east, lng)
    south = Math.min(south, lat)
    north = Math.max(north, lat)
  }
  return [west, south, east, north]
}

export function unionBounds(all: ReadonlyArray<Bounds | null>): Bounds | null {
  let result: Bounds | null = null
  for (const b of all) {
    if (!b) continue
    result = result
      ? [Math.min(result[0], b[0]), Math.min(result[1], b[1]), Math.max(result[2], b[2]), Math.max(result[3], b[3])]
      : b
  }
  return result
}

/** The middle of a shape's bounds, or null when it has no place. */
export function geometryCentre(geometry: LibraryGeometry | null): [number, number] | null {
  const bounds = geometryBounds(geometry)
  return bounds && [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]
}

/** Metres along a line (a polygon's outer ring for an area, 0 for a point). */
export function lengthMetres(geometry: LibraryGeometry | null): number {
  const path =
    geometry?.type === 'LineString' ? geometry.coordinates : geometry?.type === 'Polygon' ? geometry.coordinates[0] : []
  let km = 0
  for (let i = 1; i < path.length; i++) km += haversineKm(path[i - 1][1], path[i - 1][0], path[i][1], path[i][0])
  return km * 1000
}

const METRES_PER_DEGREE = 111_320

/** Local flat metres around `lat0`, good over the few kilometres a comparison spans. */
function projector(lat0: number) {
  const cos = Math.cos((lat0 * Math.PI) / 180)
  return ([lng, lat]: Position): [number, number] => [lng * cos * METRES_PER_DEGREE, lat * METRES_PER_DEGREE]
}

function segmentDistance(p: [number, number], a: [number, number], b: [number, number]) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const length = dx * dx + dy * dy
  const t = length ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

function insideRing(p: [number, number], ring: [number, number][]) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/**
 * Metres from `[lng, lat]` to the nearest part of the geometry (0 inside an area). Great-circle for
 * a point; a local flat projection for lines and rings, which is within a fraction of a percent
 * over tens of kilometres and orders items correctly beyond that.
 */
export function distanceMetres(from: [number, number], geometry: LibraryGeometry | null): number {
  if (!geometry) return Infinity
  if (geometry.type === 'Point')
    return haversineKm(from[1], from[0], geometry.coordinates[1], geometry.coordinates[0]) * 1000
  const project = projector(from[1])
  const p = project(from)
  const rings = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates
  const flatRings = rings.map((ring) => ring.map(project))
  if (geometry.type === 'Polygon' && flatRings[0] && insideRing(p, flatRings[0])) {
    if (!flatRings.slice(1).some((hole) => insideRing(p, hole))) return 0
  }
  let best = Infinity
  for (const ring of flatRings) {
    if (ring.length === 1) best = Math.min(best, Math.hypot(p[0] - ring[0][0], p[1] - ring[0][1]))
    for (let i = 1; i < ring.length; i++) best = Math.min(best, segmentDistance(p, ring[i - 1], ring[i]))
  }
  return best
}

/** Douglas-Peucker in local metres; keeps both ends and every vertex further than `toleranceM` off. */
export function simplifyPath(points: Position[], toleranceM: number): Position[] {
  if (points.length < 3 || !(toleranceM > 0)) return points
  const project = projector(points[0][1])
  const xy = points.map(project)
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack: Array<[number, number]> = [[0, points.length - 1]]
  while (stack.length) {
    const [first, last] = stack.pop()!
    let farthest = -1
    let distance = toleranceM
    for (let i = first + 1; i < last; i++) {
      const d = segmentDistance(xy[i], xy[first], xy[last])
      if (d > distance) {
        distance = d
        farthest = i
      }
    }
    if (farthest > 0) {
      keep[farthest] = 1
      stack.push([first, farthest], [farthest, last])
    }
  }
  return points.filter((_, index) => keep[index])
}

function simplifyRing(ring: Position[], toleranceM: number): Position[] | null {
  const open = ring.slice(0, -1)
  // Split a closed ring at its middle so both ends of each half are fixed vertices.
  const middle = Math.floor(open.length / 2)
  const first = simplifyPath(open.slice(0, middle + 1), toleranceM)
  const second = simplifyPath([...open.slice(middle), open[0]], toleranceM)
  const result = [...first, ...second.slice(1)]
  return result.length >= 4 ? result : null
}

/** The geometry with lines and rings simplified by `toleranceM`; points are kept. */
export function simplifyGeometry(geometry: LibraryGeometry | null, toleranceM: number): LibraryGeometry | null {
  if (!geometry || geometry.type === 'Point' || !(toleranceM > 0)) return geometry
  if (geometry.type === 'LineString')
    return { type: 'LineString', coordinates: simplifyPath(geometry.coordinates, toleranceM) }
  const rings = geometry.coordinates.map((ring) => simplifyRing(ring, toleranceM))
  if (!rings[0]) return geometry
  return { type: 'Polygon', coordinates: rings.filter((r): r is Position[] => r != null) }
}

export function vertexCount(geometry: LibraryGeometry | null): number {
  return geometryPositions(geometry).length
}
