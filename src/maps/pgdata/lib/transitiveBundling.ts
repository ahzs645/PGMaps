// Transitive-style alignment bundles for the road-snapped Prince George GTFS
// shapes. Build once in local metres. A crossing is not a shared edge, and a
// second trip (including the reverse trip) never buys a route another lane.
export type Point = [number, number]
export interface RouteInput {
  id: string
  coordinates: Point[]
}

export interface Corridor {
  routes: string[]
  points: Point[]
  diagram: Point[]
  lanes?: Map<string, number>[]
  startExchange?: string
  endExchange?: string
}

export const OVERVIEW_SNAP_METRES = 32
export const STREET_SNAP_METRES = 5
export const STOP_ZOOM = 13
// Expand the exchange loops only when there is room to show individual bays.
export const STREET_ZOOM = 15
export type MapMode = 'auto' | 'diagram' | 'streets'

export function transitScale(zoom: number, mode: MapMode) {
  const clamp = (n: number) => Math.min(1, Math.max(0, n))
  const street = mode === 'auto' ? clamp((zoom - STOP_ZOOM) / (STREET_ZOOM - STOP_ZOOM)) : Number(mode === 'streets')
  const width = 1.5 + 2.3 * clamp((zoom - 10) / 2.5) + 2.1 * clamp((zoom - 12.5) / 3)
  return { street, width, spacing: width, stops: zoom >= STOP_ZOOM, stopNames: zoom >= STREET_ZOOM }
}

interface Vertex {
  x: number
  y: number
  point: Point
  links: Map<Vertex, Edge>
}
interface Edge {
  routes: Set<string>
  visited: boolean
}

const distance = (a: Vertex, b: Vertex) => Math.hypot(a.x - b.x, a.y - b.y)

// Index by local cells so differently sampled shapes can be split at one
// another's interior vertices without comparing every pair of segments.
function buildGraph(shapes: RouteInput[], tolerance: number, anchors: Map<Point, string>) {
  const cells = new Map<string, Vertex[]>()
  const cellSize = 80
  const cell = (n: number) => Math.floor(n / cellSize)
  function nearby(a: Vertex, b: Vertex) {
    const result: Vertex[] = []
    // A sparse intercity segment may span thousands of empty grid cells.
    if ((Math.abs(a.x - b.x) / cellSize + 1) * (Math.abs(a.y - b.y) / cellSize + 1) > 4096)
      return Array.from(cells.values()).flat()
    for (let x = cell(Math.min(a.x, b.x) - tolerance); x <= cell(Math.max(a.x, b.x) + tolerance); x++) {
      for (let y = cell(Math.min(a.y, b.y) - tolerance); y <= cell(Math.max(a.y, b.y) + tolerance); y++) {
        const bucket = cells.get(x + ',' + y)
        if (bucket) result.push(...bucket)
      }
    }
    return result
  }
  function vertex(point: Point) {
    const v: Vertex = { x: point[0] * 65400, y: point[1] * 111320, point, links: new Map() }
    let nearest = v
    let best = tolerance
    for (const other of nearby(v, v)) {
      if (anchors.has(other.point) && other.point !== point) continue
      const d = distance(v, other)
      if (d < best) {
        best = d
        nearest = other
      }
    }
    if (nearest !== v) return nearest
    const key = cell(v.x) + ',' + cell(v.y)
    if (!cells.has(key)) cells.set(key, [])
    cells.get(key)!.push(v)
    return v
  }

  // Give a shared station priority over a nearby point on an approach.
  for (const point of anchors.keys()) vertex(point)
  const lines = shapes.map(({ id, coordinates }) => ({ id, vertices: coordinates.map(vertex) }))
  for (const { id, vertices } of lines) {
    for (let i = 1; i < vertices.length; i++) {
      const a = vertices[i - 1],
        b = vertices[i]
      if (a === b) continue
      const length = distance(a, b)
      const dx = (b.x - a.x) / length,
        dy = (b.y - a.y) / length
      const inside = nearby(a, b)
        .filter((v) => {
          if (anchors.has(v.point)) return false
          const along = (v.x - a.x) * dx + (v.y - a.y) * dy
          const across = Math.abs((v.x - a.x) * dy - (v.y - a.y) * dx)
          return along > tolerance / 2 && along < length - tolerance / 2 && across < tolerance * 0.75
        })
        .sort((p, q) => distance(a, p) - distance(a, q))
      let from = a
      for (const to of [...inside, b]) {
        let edge = from.links.get(to)
        if (!edge) {
          edge = { routes: new Set(), visited: false }
          from.links.set(to, edge)
          to.links.set(from, edge)
        }
        edge.routes.add(id)
        from = to
      }
    }
  }
  return Array.from(cells.values()).flat()
}

// Divided streets often have a cluster of successive turn vertices. At
// diagram scale the offsets can be longer than the links between them.
// Contract only connected junctions, leaving crossings and platforms alone.
function simplifyJunctions(graph: Vertex[], anchors: Map<Point, string>) {
  const junctions = graph.filter((p) => p.links.size >= 3 && !anchors.has(p.point))
  for (const a of junctions) {
    for (const [b, link] of [...a.links]) {
      if (b.links.size < 3 || anchors.has(b.point) || link.routes.size < 3 || distance(a, b) > 75) continue
      const remaining = [...a.links.values(), ...b.links.values()].filter((edge) => edge !== link)
      if ([...link.routes].some((id) => !remaining.some((edge) => edge.routes.has(id)))) continue
      a.links.delete(b)
      b.links.delete(a)
      for (const [other, edge] of b.links) {
        other.links.delete(b)
        const shared = a.links.get(other) ?? edge
        for (const id of edge.routes) shared.routes.add(id)
        a.links.set(other, shared)
        other.links.set(a, shared)
      }
      b.links.clear()
    }
  }
}

// Douglas–Peucker, preserving every junction and every change of membership.
export function simplify<T extends Pixel>(path: T[], start: number, end: number, tolerance: number, out: T[]) {
  const a = path[start],
    b = path[end]
  const dx = b.x - a.x,
    dy = b.y - a.y
  let split = -1,
    max = tolerance
  for (let i = start + 1; i < end; i++) {
    const x = path[i].x - a.x,
      y = path[i].y - a.y
    const t = Math.min(1, Math.max(0, (x * dx + y * dy) / (dx * dx + dy * dy || 1)))
    const d = Math.hypot(x - t * dx, y - t * dy)
    if (d > max) {
      max = d
      split = i
    }
  }
  if (split < 0) {
    out.push(b)
    return
  }
  simplify(path, start, split, tolerance, out)
  simplify(path, split, end, tolerance, out)
}

export function bundleRoutes(shapes: RouteInput[], tolerance = 9, anchors = new Map<Point, string>()): Corridor[] {
  const graph = buildGraph(shapes, tolerance, anchors)
  const overview = tolerance === OVERVIEW_SNAP_METRES
  if (overview) simplifyJunctions(graph, anchors)
  const corridors: Corridor[] = []
  const straight = new Map<Vertex, Map<Vertex, Corridor>>()
  const through = (v: Vertex) => {
    if (v.links.size !== 2 || anchors.has(v.point)) return false
    const [a, b] = [...v.links.values()]
    return a.routes.size === b.routes.size && [...a.routes].every((id) => b.routes.has(id))
  }
  // Start open chains at a junction first. A second pass picks up closed loops.
  for (const start of [...graph.filter((v) => !through(v)), ...graph]) {
    for (const [next, edge] of start.links) {
      if (edge.visited) continue
      const path = [start, next]
      edge.visited = true
      let cursor = next
      while (through(cursor)) {
        const link = [...cursor.links].find(([, candidate]) => !candidate.visited)
        if (!link) break
        link[1].visited = true
        cursor = link[0]
        path.push(cursor)
      }
      // Orient each complete chain once. Opposite directions of a service
      // now have the same physical side, even when the road turns.
      if (cursor.x < start.x || (cursor.x === start.x && cursor.y < start.y)) path.reverse()
      const diagram = [path[0]]
      simplify(path, 0, path.length - 1, overview ? 55 : 42, diagram)
      const corridor = {
        routes: [...edge.routes].sort((a, b) => Number(a) - Number(b)),
        points: path.map((v) => v.point),
        diagram: diagram.map((v) => v.point),
      }
      // Opposite sides of a traffic island can simplify to the same road.
      // Allocate their lanes together instead of painting two stacks.
      if (overview && diagram.length === 2) {
        const [a, b] = diagram
        const existing = straight.get(a)?.get(b)
        if (existing) {
          existing.routes = [...new Set([...existing.routes, ...edge.routes])].sort((a, b) => Number(a) - Number(b))
          continue
        }
        if (!straight.has(a)) straight.set(a, new Map())
        straight.get(a)!.set(b, corridor)
      }
      corridors.push(corridor)
    }
  }
  orientBundles(corridors)
  for (const c of corridors) {
    c.startExchange = anchors.get(c.points[0])
    c.endExchange = anchors.get(c.points[c.points.length - 1])
  }
  return corridors
}

// Continue lane order through adjacent runs with common services. Endpoint
// identity comes from the snapped vertex, not from a projected pixel cell.
function orientBundles(corridors: Corridor[]) {
  const junctions = new Map<Point, Corridor[]>()
  for (const c of corridors) {
    for (const p of [c.points[0], c.points[c.points.length - 1]]) {
      if (!junctions.has(p)) junctions.set(p, [])
      junctions.get(p)!.push(c)
    }
  }
  const seen = new Set<Corridor>()
  for (const seed of corridors) {
    if (seen.has(seed) || seed.routes.length < 2) continue
    const queue = [seed]
    seen.add(seed)
    for (const c of queue) {
      for (const p of [c.points[0], c.points[c.points.length - 1]]) {
        for (const next of junctions.get(p)!) {
          if (seen.has(next) || next.routes.filter((id) => c.routes.includes(id)).length < 2) continue
          if ((next.points[0] === p) === (c.points[0] === p)) {
            next.points.reverse()
            next.diagram.reverse()
          }
          seen.add(next)
          queue.push(next)
        }
      }
    }
  }
}

export type Pixel = { x: number; y: number }
export const mix = (a: Pixel, b: Pixel, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })

// Interpolate by distance along the path, so simplifying a bend never
// disconnects it from the adjacent street or moves either endpoint.
export function pathLengths(points: Pixel[]) {
  const lengths = [0]
  for (let i = 1; i < points.length; i++)
    lengths.push(lengths[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y))
  return lengths
}

export function alongPath(points: Pixel[], lengths: number[], at: number) {
  let i = 1,
    high = points.length - 1
  while (i < high) {
    const mid = (i + high) >>> 1
    if (lengths[mid] < at) i = mid + 1
    else high = mid
  }
  return mix(points[i - 1], points[i], (at - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1))
}

export function interpolatePaths(diagram: Pixel[], detailed: Pixel[], street: number) {
  if (!street) return diagram
  if (street === 1) return detailed
  const dl = pathLengths(detailed),
    sl = pathLengths(diagram)
  const d = dl[dl.length - 1],
    s = sl[sl.length - 1]
  if (!d || !s) return detailed
  const fractions = [...new Set([...dl.map((v) => v / d), ...sl.map((v) => v / s)])].sort((a, b) => a - b)
  return fractions.map((t) => mix(alongPath(diagram, sl, t * s), alongPath(detailed, dl, t * d), street))
}

type Approach = {
  arm: number
  ids: string[]
  points: Pixel[]
  first: boolean
  point: Pixel
  dx: number
  dy: number
  offset: number
  length: number
}

// Find the point closest to all the approaching lane axes. Averaging the
// endpoints pulls the colours together along an entire block, especially
// where a through service also turns or crosses itself (46/47 on Queensway).
function join(ends: Approach[], spacing: number, streets: boolean) {
  let x = 0,
    y = 0
  for (const e of ends) {
    x += e.point.x / ends.length
    y += e.point.y / ends.length
  }
  let xx = 0,
    yy = 0,
    xy = 0,
    u = 0,
    v = 0
  for (const { dx, dy, point } of ends) {
    const across = (point.x - x) * dy - (point.y - y) * dx
    xx += dy * dy
    yy += dx * dx
    xy -= dx * dy
    u += dy * across
    v -= dx * across
  }
  const det = xx * yy - xy * xy
  const ix = (u * yy - v * xy) / (det || 1),
    iy = (v * xx - u * xy) / (det || 1)
  // A near-parallel intersection can be blocks away. Don't extend the turn
  // past another junction or reverse the direction of a short connector.
  const fork =
    ends.length === 2 &&
    ends[0].ids.length !== ends[1].ids.length &&
    ends[0].dx * ends[1].dx + ends[0].dy * ends[1].dy < 0
  // For two axes the determinant is sin² of the angle between them.
  // A lone route leaving at less than 45° still needs the full width
  // of its incoming lane at the fork.
  const shallow = fork && ends.some((e) => e.ids.length === 1) && det <= 0.5
  if (
    !shallow &&
    det > (fork ? 0.3 : 0.035) &&
    Math.hypot(ix, iy) < spacing * 4 &&
    ends.every((e) => (x + ix - e.point.x) * e.dx + (y + iy - e.point.y) * e.dy < e.length * 0.95)
  ) {
    x += ix
    y += iy
  } else if (ends.length === 2 && ends[0].ids.length !== ends[1].ids.length) {
    const anchor = ends[0].ids.length > ends[1].ids.length ? ends[0] : ends[1]
    x = anchor.point.x
    y = anchor.point.y
  }
  for (const { point, dx, dy, length, points, first, ids } of ends) {
    const shift = Math.abs((point.x - x) * dy - (point.y - y) * dx)
    // Preserve the lane axis outside the junction. A service moving into
    // an empty slot should not drift across its neighbour for a whole block.
    // There is less room on the actual ramps than on a diagram block.
    // Confine a lane change to the intersection on nearly straight
    // through roads, especially where a third arm branches off.
    const through = !streets && ids.length > 1 && ends.some((e) => e.ids.length > 1 && e.dx * dx + e.dy * dy < -0.985)
    if (shift > 0.5 && length > spacing * (through ? 2 : streets ? 4 : 7)) {
      let taper = Math.max(spacing * 4, shift * 3)
      if (streets) taper = Math.max(spacing * 2, shift * 1.4)
      else if (through) taper = spacing
      else if (ends.length === 3) taper = spacing * 3
      const run = Math.min(length * 0.42, taper)
      // At a shallow split the two outgoing centrelines can still be
      // closer than a stroke width at the end of the taper. Carry the
      // incoming lane through the turn before easing onto the side road.
      const base = shallow && ids.length === 1 ? { x, y } : point
      points.splice(first ? 1 : points.length - 1, 0, { x: base.x + run * dx, y: base.y + run * dy })
    }
    point.x = x
    point.y = y
  }
}

function direction(p: Pixel, other: Pixel) {
  const length = Math.hypot(other.x - p.x, other.y - p.y)
  return { dx: (other.x - p.x) / (length || 1), dy: (other.y - p.y) / (length || 1), length }
}

// Round the road once, before offsetting it. The tangents of a circular
// arc remain parallel at every offset, so the outside lane gets a larger
// radius and the inside lane a smaller one. A fixed trim per colour would
// open a wedge between them, especially on turns sharper than 90 degrees.
function roundBundle(path: Pixel[], radius: number, outer: number) {
  const legs = path.slice(1).map((p, i) => direction(path[i], p))
  const turns = legs.slice(1).map((b, i) => {
    const a = legs[i]
    const angle = Math.atan2(a.dx * b.dy - a.dy * b.dx, a.dx * b.dx + a.dy * b.dy)
    return { angle, tangent: Math.tan(Math.abs(angle) / 2) }
  })
  const result = [path[0]]
  for (const [i, { angle, tangent }] of turns.entries()) {
    const p = path[i + 1],
      a = legs[i],
      b = legs[i + 1]
    // A fillet consumes r * tan(angle/2) on each adjacent straight.
    // Share a short block in proportion to the two turns. Giving half
    // to a tiny deflection can make the next inside lane turn backwards.
    const size = Math.min(
      radius,
      (0.94 * a.length) / (tangent + (turns[i - 1]?.tangent ?? tangent)),
      (0.94 * b.length) / (tangent + (turns[i + 1]?.tangent ?? tangent)),
    )
    const trim = size * tangent
    if (Math.abs(angle) < 0.15 || trim < 1 || size <= outer) {
      result.push(p)
      continue
    }
    const r = Math.sign(angle) * size
    const x = p.x - trim * a.dx - r * a.dy,
      y = p.y - trim * a.dy + r * a.dx
    // Use the intersections of successive tangents. Offsetting these
    // vertices preserves the straight entrance and exit exactly.
    const n = Math.ceil(Math.abs(angle) / 0.25)
    const step = angle / n,
      scale = r / Math.cos(step / 2)
    for (let j = 0; j < n; j++) {
      const cos = Math.cos((j + 0.5) * step),
        sin = Math.sin((j + 0.5) * step)
      result.push({ x: x + scale * (a.dy * cos + a.dx * sin), y: y + scale * (a.dy * sin - a.dx * cos) })
    }
  }
  result.push(path.at(-1)!)
  return result
}

// Offset a common centreline, including at fractional zooms. Interpolating
// different lanes separately moves the outside of a bend faster than the
// inside and causes lanes to run through each other halfway through a zoom.
function parallel(path: Pixel[], offset: number) {
  if (!offset) return path.map((p) => ({ ...p }))
  return path.map((p, i) => {
    const a = direction(path[i - 1] ?? p, p),
      b = direction(p, path[i + 1] ?? p)
    // At a hairpin let the outer lane extend only as far as the
    // adjacent blocks permit. A fixed cutoff clips long turns.
    const limit = Math.max(Math.abs(offset) * 2.5, 0.42 * Math.min(a.length, b.length))
    const scale =
      offset /
      Math.max(0.025, 1 + a.dx * b.dx + a.dy * b.dy, (Math.abs(offset) * Math.hypot(a.dx + b.dx, a.dy + b.dy)) / limit)
    return { x: p.x - (a.dy + b.dy) * scale, y: p.y + (a.dx + b.dx) * scale }
  })
}

// Two successive corridors can turn back to back at the same intersection.
// Use concentric circular arcs for the parallel lanes of each turn. Split
// the arc at its midpoint so both drawn paths still meet at exactly one point.
function planTurn(a: Approach, b: Approach) {
  const p = a.point
  const u = direction(p, a.points.at(a.first ? 1 : -2)!)
  const v = direction(p, b.points.at(b.first ? 1 : -2)!)
  const turn = u.dy * v.dx - u.dx * v.dy
  const cos = -u.dx * v.dx - u.dy * v.dy
  if (Math.abs(turn) < 0.24 || cos < -0.82) return
  const tanHalf = Math.abs(turn) / (1 + cos)
  const offset = Math.sign(turn) * (b.offset - a.offset) * 0.5
  const limit = Math.min(u.length, v.length) / tanHalf
  return { a, b, p, u, turn, cos, tanHalf, offset, limit }
}

type Turn = NonNullable<ReturnType<typeof planTurn>>

function roundTurn(plan: Turn, radius: number) {
  const { a, b, p, u, turn, cos, tanHalf, offset } = plan
  const r = radius - offset
  if (r < 0.65 || r * tanHalf < 1) return
  const tx = p.x + u.dx * r * tanHalf,
    ty = p.y + u.dy * r * tanHalf
  const x = -u.dy * r * Math.sign(turn),
    y = u.dx * r * Math.sign(turn)
  const angle = Math.atan2(turn, cos)
  const arc = []
  const n = 2 * Math.max(2, Math.ceil(Math.abs(angle) * 1.8))
  for (let i = 0; i <= n; i++) {
    const sin = Math.sin((angle * i) / n),
      c = Math.cos((angle * i) / n) - 1
    arc.push({ x: tx + c * x - sin * y, y: ty + sin * x + c * y })
  }
  const attach = (e: Approach, part: Pixel[]) => {
    if (e.first) e.points.splice(0, 1, ...part.reverse())
    else e.points.splice(e.points.length - 1, 1, ...part)
  }
  attach(a, arc.slice(0, n / 2 + 1))
  attach(b, arc.slice(n / 2).reverse())
}

// Choose the two arms that carry the most of the same routes. Break
// ties using adjacent lanes, then continue an intact bundle straight
// ahead. An isolated side road cannot pull any of those lanes off axis.
function sideBranches(id: string, ends: Approach[], streets: boolean) {
  const sorted = ends.slice().sort((a, b) => b.ids.length - a.ids.length)
  const [a, b, c] = sorted
  if (ends.length > 3) {
    // At a crossroads (Tyner), keep the entire main road together.
    if (!streets && c.ids.length < b.ids.length && b.ids.length >= 3 && a.dx * b.dx + a.dy * b.dy < -0.985)
      return sorted.slice(2)
    return []
  }
  const options = sorted.map((spur, i) => {
    const u = sorted[(i + 1) % 3],
      v = sorted[(i + 2) % 3]
    const shared = u.ids.filter((other) => v.ids.includes(other))
    const adjacent = shared.filter((other) =>
      [u, v].every((e) => Math.abs(e.ids.indexOf(id) - e.ids.indexOf(other)) === 1),
    ).length
    const dot = u.dx * v.dx + u.dy * v.dy
    const angle = shared.length === a.ids.length ? -dot : -Math.abs(dot)
    return { spur, shared: shared.length, adjacent, dot, angle }
  })
  const best = options.sort((u, v) => v.shared - u.shared || v.adjacent - u.adjacent || v.angle - u.angle)[0]
  if (best.shared < 2 || best.dot >= 0.85) return []
  // On real carriageways only join identical stacks. A close pair of
  // ramps can run side by side for some distance before splitting.
  if (streets && (best.shared < a.ids.length || c.ids.length >= best.shared)) return []
  return [best.spur]
}

// Each group shares an entrance and exit. Fit the entire stack into
// the shortest approach, keeping a separate radius for each lane.
function roundGroup(group: Turn[], spacing: number, street: number, backToBack: boolean) {
  const radius = spacing * (backToBack ? 4 - 2 * street : 3 - 2 * street)
  const budget = backToBack ? 0.94 : group.length > 1 && street < 1 ? 0.8 : 0.48
  if (street === 1) {
    for (const t of group) roundTurn(t, Math.min(radius, t.limit * budget + t.offset))
    return
  }
  group.sort((a, b) => b.offset - a.offset)
  // On a short block, spend only the room left after the innermost
  // pair has enough length to make its own turn.
  const room = Math.max(0, Math.min(...group.map((t) => t.limit * budget + t.offset)) - group[0].offset)
  let extra = 0
  for (const [i, t] of group.entries()) {
    if (i) {
      // When a through service joins between two turning pairs, make
      // space for it on the exit only (15th at Tabor). At the midpoint
      // of a right angle, increasing a radius by r closes the diagonal
      // gap by (sqrt(2)-1) * r. The average offset gives half a slot.
      const previous = group[i - 1]
      const entry = Math.abs(t.a.offset - previous.a.offset)
      const exit = Math.abs(t.b.offset - previous.b.offset)
      extra += (Math.abs(entry - exit) * 0.5) / (Math.SQRT2 - 1)
    }
    t.offset -= Math.min(room, extra)
  }
  const inner = group[0]
  // A single route turning inside two wide stacks should stay tucked
  // against the junction instead of leaving a hole in its middle.
  const tight = group.length === 1 && Math.min(inner.a.ids.length, inner.b.ids.length) >= 3
  const preferred = tight ? inner.offset + spacing * 0.8 : Math.max(radius, inner.offset + spacing * 0.3)
  const common = Math.min(preferred, ...group.map((t) => t.limit * budget + t.offset))
  for (const t of group) roundTurn(t, common)
}

// A spur can meet a service that continues around a corner with other
// routes. Keep the through turn intact, then extend the spur along its
// own axis until it meets that colour, even on the inside of the bend.
function attachSpur(spur: Approach, through: Approach[], spacing: number) {
  const { point: p, dx, dy } = spur
  let nearest = spacing * 7
  let target: Pixel | undefined
  for (const { points, first } of through) {
    let a = points.at(first ? 0 : -1)!
    for (let i = 1; i < points.length; i++) {
      const b = points.at(first ? i : -i - 1)!
      const x = b.x - a.x,
        y = b.y - a.y
      const det = dx * y - dy * x
      // Intersect p + t * direction with the segment a + u * (b - a).
      const t = det ? ((a.x - p.x) * y - (a.y - p.y) * x) / det : Infinity
      const u = det ? ((a.x - p.x) * dy - (a.y - p.y) * dx) / det : Infinity
      if (u >= 0 && u <= 1 && t < spur.length * 0.95 && Math.abs(t) < nearest) {
        target = mix(a, b, u)
        nearest = Math.abs(t)
      }
      if (Math.hypot(b.x - p.x, b.y - p.y) > spacing * 7) break
      a = b
    }
  }
  if (!target) {
    target = through[0].points.at(through[0].first ? 0 : -1)!
    // Very shallow intersections may not reach the through line
    // within this block. Avoid pulling a whole long road off axis.
    if (spur.length > spacing * 9 && Math.abs((p.x - target.x) * dy - (p.y - target.y) * dx) > 0.5) {
      const run = Math.min(spur.length * 0.42, spacing * 2.5)
      spur.points.splice(spur.first ? 1 : spur.points.length - 1, 0, { x: p.x + dx * run, y: p.y + dy * run })
    }
  }
  Object.assign(p, target)
}

// Project each shared alignment once and lay out lanes at a constant pixel
// pitch. The detailed graph can split opposing carriageways at street scale.
export function layoutLanes(
  corridors: Corridor[],
  project: (point: Point) => Pixel,
  street: number,
  spacing: number,
  hidden: Set<string>,
  width: number,
  height: number,
  onExchange?: (name: string, center: Pixel, edge: Pixel) => void,
  onTerminus?: (point: Point, ids: string[], center: Pixel) => void,
) {
  const lanes: { id: string; points: Pixel[] }[] = []
  const junctions = new Map<Point, Map<string, Approach[]>>()
  function register(
    node: Point,
    side: number,
    id: string,
    points: Pixel[],
    first: boolean,
    offset: number,
    ids: string[],
  ) {
    if (!junctions.has(node)) junctions.set(node, new Map())
    const routes = junctions.get(node)!
    if (!routes.has(id)) routes.set(id, [])
    const point = points.at(first ? 0 : -1)!
    const axis = direction(point, points.at(first ? 1 : -2)!)
    routes
      .get(id)!
      .push({ arm: 2 * side + Number(first), point, points, first, ...axis, offset: first ? offset : -offset, ids })
  }
  for (const [index, corridor] of corridors.entries()) {
    const ids = corridor.routes.filter((id) => !hidden.has(id))
    if (!ids.length) continue
    const diagram = street === 1 ? [] : corridor.diagram.map(project)
    const detailed = street === 0 ? [] : corridor.points.map(project)
    const path = [...diagram, ...detailed]
    if (
      path.every((p) => p.x < -40) ||
      path.every((p) => p.y < -40) ||
      path.every((p) => p.x > width + 40) ||
      path.every((p) => p.y > height + 40)
    )
      continue
    const samples = interpolatePaths(diagram, detailed, street)
    // Both samples of a corner can land just a fraction of a pixel apart
    // during a zoom. Remove that extra vertex before constructing offsets.
    const offsets = ids.map((id, i) => (corridor.lanes?.[0]?.get(id) ?? i - (ids.length - 1) / 2) * spacing)
    const lanesById = corridor.lanes?.[0]
    const order = lanesById ? ids.slice().sort((a, b) => (lanesById.get(a) ?? 0) - (lanesById.get(b) ?? 0)) : ids
    let centerline = samples
    if (street && samples.length > 2 && (street < 1 || ids.length > 1)) {
      centerline = [samples[0]]
      simplify(samples, 0, samples.length - 1, spacing * (street === 1 ? 0.28 : 0.45), centerline)
    }
    if (ids.length > 1 && centerline.length > 2) {
      // A bend sampled in both paths can acquire a short extra leg
      // during interpolation. With less than one lane of room the inner
      // offset can double back. Keep the sharper turn and both endpoints.
      if (street > 0 && street < 1) {
        centerline = centerline.filter((p, i, path) => {
          if (!i || i === path.length - 1) return true
          const a = direction(path[i - 1], p)
          const b = direction(p, path[i + 1])
          return Math.min(a.length, b.length) >= spacing || a.dx * b.dx + a.dy * b.dy <= Math.SQRT1_2
        })
      }
      const outer = Math.max(...offsets.map(Math.abs))
      centerline = roundBundle(centerline, Math.max(outer + spacing, Math.min(2.4 * spacing, 11 - 7 * street)), outer)
    }
    ids.forEach((id, i) => {
      const offset = offsets[i]
      const points = parallel(centerline, offset)
      // Terminate each approach under one transfer symbol. Pairwise corner
      // joins across the platform would send lanes across one another.
      for (const first of [true, false]) {
        const name = first ? corridor.startExchange : corridor.endExchange
        const end = points.at(first ? 0 : -1)!
        if (name) {
          const index = first ? 0 : -1
          const center = centerline.at(index)!
          onExchange?.(name, center, end)
          if (first) points.unshift(center)
          else points.push(center)
        } else {
          register(corridor.points.at(first ? 0 : -1)!, index, id, points, first, offset, order)
        }
      }
      lanes.push({ id, points })
    })
  }
  const spurs: { spur: Approach; through: Approach[] }[] = []
  for (const [node, junction] of junctions) {
    if (onTerminus && [...junction.values()].every((ends) => ends.length === 1)) {
      const ends = [...junction.values()].map(([e]) => e.point)
      const center = ends.reduce((p, q, i) => mix(p, q, 1 / (i + 1)))
      onTerminus(node, [...junction.keys()], center)
    }
    for (const [id, ends] of junction) {
      if (ends.length >= 3) {
        for (const spur of sideBranches(id, ends, street === 1)) {
          ends.splice(ends.indexOf(spur), 1)
          spurs.push({ spur, through: ends })
        }
      }
      if (ends.length > 1) join(ends, spacing, street === 1)
    }
  }
  for (const junction of junctions.values()) {
    // Opposing pairs turning away from one another need room to clear
    // the middle of the junction, as on 5th Avenue at Tabor Boulevard.
    const backToBack =
      junction.size >= 2 &&
      [...junction.values()].every(
        (ends) => ends.length === 2 && Math.abs(ends[0].dx * ends[1].dx + ends[0].dy * ends[1].dy) < 0.45,
      )
    const turns = new Map<string, Turn[]>()
    for (const ends of junction.values()) {
      if (ends.length !== 2) continue
      const [a, b] = ends
      const plan = planTurn(a, b)
      if (!plan) continue
      const key = a.arm + '/' + b.arm
      if (!turns.has(key)) turns.set(key, [])
      turns.get(key)!.push(plan)
    }
    for (const group of turns.values()) roundGroup(group, spacing, street, backToBack)
  }
  for (const { spur, through } of spurs) attachSpur(spur, through, spacing)
  return lanes
}
