import { alongSegment } from '@pgmaps/geo-toolkit/editing/segment'
import { ringArea2 } from '@pgmaps/geo-toolkit/file-geodatabase/rings'
import type { Grid, NodeXY } from './catalogue'
import type { Way } from './landmarks'

/** Sample the exact triangles used by the plate. No interpolation across unsupported samples. */
export function sampleAt(grid: Grid, [x, y]: NodeXY) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > grid.columns - 1 || y < 0 || y > grid.rows - 1)
    return null
  const col = Math.min(Math.floor(x), grid.columns - 2),
    row = Math.min(Math.floor(y), grid.rows - 2)
  const i = row * grid.columns + col,
    dx = x - col,
    dy = y - row
  const weights = dx + dy <= 1 ? [1 - dx - dy, dx, dy, 0] : [0, 1 - dy, 1 - dx, dx + dy - 1]
  const indices = [i, i + 1, i + grid.columns, i + grid.columns + 1]
  let z = 0
  for (let j = 0; j < 4; j++) {
    if (weights[j] < 1e-9) continue
    const dm = grid.dm[indices[j]]
    if (dm === null) return null
    z += (weights[j] * dm) / 10
  }
  return z
}

type Elevation = { x: number; y: number | null; at: NodeXY }

/** The terrain triangles meet along integer rows, columns and x+y diagonals.
 * Sample each intersection and path vertex. Within a single triangle ground height
 * is linear, so this also captures turns and local extrema without adding a datum. */
function cuts(a: NodeXY, b: NodeXY) {
  const stops = [1]
  for (const [from, to] of [
    [a[0], b[0]],
    [a[1], b[1]],
    [a[0] + a[1], b[0] + b[1]],
  ]) {
    const lo = Math.min(from, to),
      hi = Math.max(from, to)
    for (let k = Math.floor(lo) + 1; k < hi; k++) stops.push((k - from) / (to - from))
  }
  return stops.sort((x, y) => x - y)
}

const same = (a: NodeXY, b: NodeXY) => a[0] === b[0] && a[1] === b[1]
const separation = (a: NodeXY, b: NodeXY) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** Horizontal UTM distance and unraised terrain only. Disjoint pieces use separate profiles. */
export function groundSection(grid: Grid, path: NodeXY[]) {
  if (path.length < 2 || !path.every(([x, y]) => x >= 0 && y >= 0 && x <= grid.columns - 1 && y <= grid.rows - 1))
    return null
  const points: Elevation[] = [{ x: 0, y: sampleAt(grid, path[0]), at: path[0] }]
  let length = 0,
    covered = 0,
    ascent = 0,
    descent = 0
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i],
      distance = separation(a, b) * grid.step
    if (!distance) continue
    const at = (t: number): NodeXY => (t === 1 ? b : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
    let last = 0
    for (const t of cuts(a, b)) {
      if (t - last < 1e-10 || (t < 1 && 1 - t < 1e-10)) continue
      const prev = points[points.length - 1],
        point = at(t)
      const next = { x: length + t * distance, y: sampleAt(grid, point), at: point }
      if (prev.y !== null && next.y !== null) {
        // Two supported endpoints on opposite sides of a missing vertex can enclose
        // an unsupported interval even when neither endpoint uses that vertex.
        const mid = (last + t) / 2,
          interior = at(mid)
        if (sampleAt(grid, interior) === null) points.push({ x: length + mid * distance, y: null, at: interior })
        else {
          covered += next.x - prev.x
          const dz = next.y - prev.y
          ascent += Math.max(0, dz)
          descent += Math.max(0, -dz)
        }
      }
      points.push(next)
      last = t
    }
    length += distance
  }
  if (!length) return null
  const z = points.flatMap((p) => (p.y === null ? [] : [p.y]))
  if (!z.length) return null
  const complete = z.length === points.length
  const rise = complete ? z[z.length - 1] - z[0] : null
  const closed = same(path[0], path[path.length - 1])
  return {
    length,
    covered,
    closed,
    rise,
    ascent: complete ? ascent : null,
    descent: complete ? descent : null,
    grade: rise === null || closed || length < grid.step ? null : (100 * rise) / length,
    points,
    low: Math.min(...z),
    high: Math.max(...z),
  }
}

export const transect = (grid: Grid, ends: NodeXY[]) => (ends.length === 2 ? groundSection(grid, ends) : null)
export type Profile = NonNullable<ReturnType<typeof groundSection>>

/** A clipped line can have several separate pieces. Never measure across the space
 * between them. Plan lengths are independent of the elevation grid's coverage. */
export function measureWay(grid: Grid, way: Way) {
  const pieces = way.paths.map((path) => ({
    path,
    length: path.reduce((m, b, i) => (i ? m + grid.step * separation(path[i - 1], b) : 0), 0),
  }))
  const length = pieces.reduce((total, p) => total + p.length, 0)
  const ring = way.paths[0]
  // The importer verifies that this is an entire simple outline with no relation
  // membership. Unknown inner rings or an open clip cannot establish an area.
  const area =
    way.layer === 'building' &&
    way.completeRing === true &&
    pieces.length === 1 &&
    ring.length >= 4 &&
    same(ring[0], ring[ring.length - 1])
      ? (Math.abs(ringArea2(ring)) * grid.step ** 2) / 2
      : null
  return { pieces, length, area: area && Number.isFinite(area) ? area : null }
}
export type WayMeasures = ReturnType<typeof measureWay>

export function nearestPiece(at: NodeXY, way: Way) {
  let best = Infinity,
    part = 0
  for (const [index, path] of way.paths.entries()) {
    for (let i = 1; i < path.length; i++) {
      const { away } = alongSegment(at, path[i - 1], path[i])
      if (away < best) {
        best = away
        part = index
      }
    }
  }
  return part
}
