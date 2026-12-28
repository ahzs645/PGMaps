import { alignStreets } from '../lib/transitAlignments'
import { bundleRoutes, simplify, type Corridor, type Point, type RouteInput } from '../lib/transitiveBundling'

// Local ground metres, as in the street graph. Compare a sample to the whole
// segment because the two directions often use different sampling intervals.
const east = 65400
const north = 111320
function follows(samples: Point[], road: Point[], tolerance: number) {
  return samples.every(([x, y]) =>
    road.some(([u, v], i) => {
      if (!i) return false
      const dx = (road[i - 1][0] - u) * east
      const dy = (road[i - 1][1] - v) * north
      const px = (x - u) * east
      const py = (y - v) * north
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)))
      return (px - t * dx) ** 2 + (py - t * dy) ** 2 <= tolerance ** 2
    }),
  )
}

// A sparse trip can jump straight from A to C while a denser trip follows
// the same road via B. Snapping vertices alone leaves a thin triangle and
// draws two overlapping sets of lanes. Keep the path with the junctions
// when both ends agree and the paths stay close in both directions.
function shareRoads(graph: Corridor[], tolerance: number) {
  const links = new Map<Point, Set<Corridor>>()
  const lengths = new Map<Corridor, number>()
  for (const edge of graph) {
    const { points } = edge
    let length = 0
    for (let i = 1; i < points.length; i++)
      length += Math.hypot((points[i][0] - points[i - 1][0]) * east, (points[i][1] - points[i - 1][1]) * north)
    lengths.set(edge, length)
    for (const p of [points[0], points.at(-1)!]) {
      if (!links.has(p)) links.set(p, new Set())
      links.get(p)!.add(edge)
    }
  }
  const removed = new Set<Corridor>()
  // Try replacing a long edge first so the interior branches survive.
  for (const edge of [...graph].sort((a, b) => lengths.get(b)! - lengths.get(a)!)) {
    const start = edge.points[0]
    const end = edge.points.at(-1)!
    if (start === end) continue
    const seen = new Set([start])
    const queue = [{ at: start, path: [start], via: [] as Corridor[], length: 0 }]
    search: for (const state of queue) {
      for (const next of links.get(state.at)!) {
        if (next === edge) continue
        const forward = next.points[0] === state.at
        const at = forward ? next.points.at(-1)! : next.points[0]
        const length = state.length + lengths.get(next)!
        if (seen.has(at) || length > lengths.get(edge)! + tolerance || !follows(next.points, edge.points, tolerance))
          continue
        const path = state.path.concat(forward ? next.points.slice(1) : next.points.slice(0, -1).reverse())
        const via = [...state.via, next]
        if (at !== end) {
          seen.add(at)
          queue.push({ at, path, via, length })
          continue
        }
        if (!follows(edge.points, path, tolerance)) continue
        for (const part of via)
          part.routes = [...new Set([...part.routes, ...edge.routes])].sort((a, b) => Number(a) - Number(b))
        links.get(start)!.delete(edge)
        links.get(end)!.delete(edge)
        removed.add(edge)
        break search
      }
    }
  }
  return graph.filter((edge) => !removed.has(edge))
}

type Arm = { edge: Corridor; first: boolean; count: number; dx: number; dy: number; length: number }

// Two carriageways can leave a junction at an angle of just a few degrees.
// With centred lane offsets the innermost colours would cover one another
// for a whole block. Give the two stacks room on the initial approach.
function openForks(graph: Corridor[], pitch: number) {
  const ends = new Map<Point, Arm[]>()
  for (const edge of graph) {
    const lanes = edge.lanes?.[0]
    if (!lanes?.size) continue
    const center = (Math.min(...lanes.values()) + Math.max(...lanes.values())) / 2
    for (const [id, slot] of lanes) lanes.set(id, slot - center)
    for (const first of [true, false]) {
      const p = edge.points.at(first ? 0 : -1)!
      const q = edge.points.at(first ? 1 : -2)!
      const x = (q[0] - p[0]) * east
      const y = (q[1] - p[1]) * north
      const length = Math.hypot(x, y)
      if (!length) continue
      if (!ends.has(p)) ends.set(p, [])
      ends.get(p)!.push({ edge, first, count: lanes.size, dx: x / length, dy: y / length, length })
    }
  }
  for (const [p, arms] of ends) {
    const moved = new Set<Arm>()
    for (const [i, a] of arms.entries()) {
      for (const b of arms.slice(i + 1)) {
        if (a.edge === b.edge || moved.has(a) || moved.has(b) || a.dx * b.dx + a.dy * b.dy < 0.9) continue
        const turn = a.dx * b.dy - a.dy * b.dx
        const gap = Math.min(3, (a.count + b.count) / 2) * pitch
        const run = Math.min(2 * gap, a.length * 0.45, b.length * 0.45)
        const shift = Math.min(run * 0.45, (gap - Math.abs(turn) * run) / 2)
        for (const arm of [a, b]) {
          const offset = shift * (arm === a ? -1 : 1) * (turn < 0 ? -1 : 1)
          const path = arm.edge.points
          path.splice(arm.first ? 1 : path.length - 1, 0, [
            p[0] + (arm.dx * run - arm.dy * offset) / east,
            p[1] + (arm.dy * run + arm.dx * offset) / north,
          ])
          moved.add(arm)
        }
      }
    }
  }
}

// At city latitude a route stroke occupies about 10 m at z14.5 and 2 m at
// z17. Keep the stacks on one centreline until there is room for each
// carriageway. Each level is built lazily, then reused when filtering routes.
const levels = [
  { snap: 25, pitch: 10 },
  { snap: 24, pitch: 5 },
  { snap: 8, pitch: 2 },
]
const geometry = new WeakMap<RouteInput[], Map<number, Corridor[]>>()

function streets(shapes: RouteInput[], snap: number, pitch: number) {
  // Allow a sparse section to differ by two additional traffic lanes when
  // both ends already coincide. Keep actual blocks, turnarounds and bays.
  const roads = shareRoads(bundleRoutes(shapes, snap), snap + 7)
  for (const edge of roads) {
    if (edge.points.length <= 2) continue
    const samples = edge.points.map((point) => ({ point, x: point[0] * east, y: point[1] * north }))
    const kept = [samples[0]]
    simplify(samples, 0, samples.length - 1, pitch * 1.4, kept)
    if (kept[0].point !== kept.at(-1)!.point || kept.length > 3) edge.points = kept.map((v) => v.point)
  }
  return roads
}

export function streetNetwork(shapes: RouteInput[], hidden: Set<string>) {
  const cache = new Map<number, Corridor[]>()
  const roads = geometry.get(shapes) ?? new Map<number, Corridor[]>()
  geometry.set(shapes, roads)
  return (zoom: number) => {
    const { snap, pitch } = levels[zoom < 16 ? 0 : zoom < 17.25 ? 1 : 2]
    let graph = cache.get(snap)
    if (!graph) {
      if (!roads.has(snap)) roads.set(snap, streets(shapes, snap, pitch))
      graph = alignStreets(roads.get(snap)!, hidden)
      // Fork easing adds control points specific to this set of visible routes.
      for (const edge of graph) edge.points = edge.points.slice()
      openForks(graph, pitch)
      cache.set(snap, graph)
    }
    return graph
  }
}
