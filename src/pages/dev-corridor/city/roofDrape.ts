import { Vector2 } from 'three'
import type { Relief } from './cityModel'
import { meshHeight } from './terrain'

// In terrain grid coordinates the mesh changes plane at integer columns,
// rows and NE–SW diagonals. Cut both the fill and the perimeter there.
const axes = [(p: Vector2) => p.x, (p: Vector2) => p.y, (p: Vector2) => p.x + p.y]
const epsilon = 1e-9

function partition(points: Vector2[], closed: boolean, emit: (part: Vector2[]) => void) {
  for (const axis of axes) {
    const values = points.map(axis)
    const first = Math.floor(Math.min(...values) + epsilon) + 1
    const last = Math.ceil(Math.max(...values) - epsilon) - 1
    if (first > last) continue
    const cut = Math.floor((first + last) / 2)
    const low: Vector2[] = [],
      high: Vector2[] = []
    for (let i = 0; i < points.length; i++) {
      const a = values[i] - cut
      if (a <= epsilon) low.push(points[i])
      if (a >= -epsilon) high.push(points[i])
      const j = (i + 1) % points.length
      if (!closed && j === 0) break
      const b = values[j] - cut
      if ((a < -epsilon && b > epsilon) || (b < -epsilon && a > epsilon)) {
        const crossing = points[i].clone().lerp(points[j], a / (a - b))
        low.push(crossing)
        high.push(crossing)
      }
    }
    partition(low, closed, emit)
    partition(high, closed, emit)
    return
  }
  emit(points)
}

/** Buildings with no measured height are ground markings. Follow the actual
 * triangle planes in terrain.ts, including rises inside long footprints. */
export function drapeFootprint(
  grid: Relief,
  rings: Vector2[][],
  triangles: number[][],
  vertex: (x: number, y: number, z: number) => number,
  faces: number[],
  edges: number[],
) {
  const { side, spacing } = grid
  const half = (side - 1) / 2
  const paths = rings.map((ring) => ring.map((p) => new Vector2(p.x / spacing + half, p.y / spacing + half)))
  const flat = paths.flat()
  const shared = new Map<string, { x: number; z: number; id: number }>()
  function position(p: Vector2) {
    const x = Math.fround((p.x - half) * spacing),
      z = Math.fround((p.y - half) * spacing)
    const key = x + ',' + z
    const previous = shared.get(key)
    if (previous !== undefined) return previous
    const point = { x, z, id: vertex(x, meshHeight(grid, x, z), z) }
    shared.set(key, point)
    return point
  }

  // Each clipped triangle is convex. Triangulate it facing up, leaving holes
  // from the original triangulation intact and all internal edges unoutlined.
  for (const tri of triangles) {
    partition(
      tri.map((i) => flat[i]),
      true,
      (polygon) => {
        const points = polygon.map(position)
        for (let i = 1; i + 1 < points.length; i++) {
          const a = points[0],
            b = points[i],
            c = points[i + 1]
          // Skip tiny slivers that fold back or collapse at GPU float precision.
          if ((b.x - a.x) * (c.z - a.z) > (b.z - a.z) * (c.x - a.x)) faces.push(a.id, c.id, b.id)
        }
      },
    )
  }
  for (const path of paths) {
    for (let i = 0; i < path.length; i++) {
      partition([path[i], path[(i + 1) % path.length]], false, ([a, b]) => {
        const start = position(a).id,
          end = position(b).id
        if (start !== end) edges.push(start, end)
      })
    }
  }
}
