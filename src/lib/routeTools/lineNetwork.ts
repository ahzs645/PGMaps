/**
 * A graph over lines (trails, roads, a plan's own routes) whose junctions are only where lines share
 * an exact vertex or where a line's end lies on another line: a crossing in the drawing alone is not
 * evidence of a connection (a bridge, a tunnel, an overpass, two tiles' buffers). Extracted from the
 * Mini map's loop search (`src/lib/mapApps/trailLoopGraph.ts`), which builds its graph here, so the
 * loop suggestions and the route tools' snapping (`snapping.ts`) share one rule.
 *
 * - Vertices are keyed by their position in a local tangent frame to the centimetre, so the same
 *   vertex in two lines (or two tiles) is one node.
 * - An unshared line end within `JOIN_TOLERANCE_METRES` of another line is moved onto it (that line
 *   is split there); never joined by an added straight connector.
 * - A line end that a tile clipped (`startClipped`, `endClipped`) is not a real end and joins nothing.
 * - Each line becomes edges between junctions, both ways unless it is one-way (`direction`); bends
 *   stay as the edge's path. Both directions share an id.
 * - `starts` (for the loop search) are the nearest points of up to `maxStarts` lines within
 *   `startReach` metres of `origin`, split into the graph.
 *
 * Positions are [longitude, latitude]. DOM-free and Hermes-safe (`docs/route-tools.md`).
 */
export type Point = [number, number]

/** A line to put in the graph. `tag` is carried to its edges, for a caller to say what a stretch is. */
export type NetworkLine = {
  path: Point[]
  name: string
  /** 1 one way along the path, -1 against it, 0 both. */
  direction: -1 | 0 | 1
  startClipped?: boolean
  endClipped?: boolean
  tag?: string
}

export type NetworkVertex = { point: Point; x: number; y: number; refs: number; edges?: NetworkEdge[] }
export type NetworkEdge = {
  /** Shared by both directions of one stretch; stable only within one graph. */
  id: number
  /** From its start junction to its end junction, bends included. */
  path: NetworkVertex[]
  name: string
  /** Metres, in the graph's local frame. */
  length: number
  /** Twice the signed area under the path (shoelace), for telling a real loop from a doubled line. */
  area: number
  reversible: boolean
  tag?: string
}
type Way = Omit<NetworkLine, 'path'> & { path: NetworkVertex[] }
type Hit = { way: Way; index: number; t: number; distance: number }

export interface LineNetworkOptions {
  /** How far from the origin a start may be, in metres (the loop search's 250). */
  startReach?: number
  /** How many starts to split in; 0 for none (snapping and routing need none). */
  maxStarts?: number
  /** Work allowed for joining line ends before the area counts as too dense. */
  joinBudget?: number
}

export interface LineNetwork {
  starts: NetworkVertex[]
  /** One edge per stretch, by id (the first direction added). */
  geometry: Map<number, NetworkEdge>
  /** The local frame's origin. */
  origin: Point
}

/** A line end this close to another line, in metres, is on it. */
export const JOIN_TOLERANCE_METRES = 4
export const DEFAULT_START_REACH = 250
export const DEFAULT_MAX_STARTS = 12
export const DEFAULT_JOIN_BUDGET = 600000
export const tooDense = 'This area has too many trails. Try a shorter loop or fewer layers.'
const tolerance = JOIN_TOLERANCE_METRES
const cell = 32

/** Local tangent coordinates keep repeated segment projections inexpensive. */
export function buildLineNetwork(
  lines: readonly NetworkLine[],
  [lon, lat]: Point,
  options: LineNetworkOptions = {},
): LineNetwork {
  const reach = options.startReach ?? DEFAULT_START_REACH
  const maxStarts = options.maxStarts ?? DEFAULT_MAX_STARTS
  const dy = (6371000 * Math.PI) / 180,
    dx = dy * Math.cos((lat * Math.PI) / 180)
  const points = new Map<string, NetworkVertex>()
  function vertex(point: Point) {
    const x = (point[0] - lon) * dx,
      y = (point[1] - lat) * dy
    const key = Math.round(x * 100) + ',' + Math.round(y * 100)
    let v = points.get(key)
    if (!v) {
      v = { point, x, y, refs: 0 }
      points.set(key, v)
    }
    v.refs++
    return v
  }
  const ends = new Map<string, { way: Way; end: NetworkVertex }[]>()
  const ways = lines.map((line) => ({ ...line, path: line.path.map(vertex) }))
  for (const way of ways) {
    for (const end of [!way.startClipped && way.path[0], !way.endClipped && way.path.at(-1)!]) {
      if (!end) continue
      const key = Math.floor(end.x / cell) + ',' + Math.floor(end.y / cell)
      if (!ends.has(key)) ends.set(key, [])
      ends.get(key)!.push({ way, end })
    }
  }
  const snaps = new Map<NetworkVertex, Hit>()
  const near: Hit[] = []
  let budget = options.joinBudget ?? DEFAULT_JOIN_BUDGET
  for (const way of ways) {
    let closest: Hit | undefined
    for (let i = 1; i < way.path.length; i++) {
      const a = way.path[i - 1],
        b = way.path[i]
      if (a === b) continue
      const vx = b.x - a.x,
        vy = b.y - a.y,
        length2 = vx * vx + vy * vy
      function project(x: number, y: number, limit: number) {
        const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (y - a.y) * vy) / length2))
        const distance = Math.hypot(a.x + t * vx - x, a.y + t * vy - y)
        if (distance <= limit) return { way, index: i, t, distance }
      }
      if (maxStarts > 0) {
        const hit = project(0, 0, closest?.distance ?? reach)
        if (hit) closest = hit
      }
      const east = Math.floor((Math.max(a.x, b.x) + tolerance) / cell)
      const north = Math.floor((Math.max(a.y, b.y) + tolerance) / cell)
      for (let x = Math.floor((Math.min(a.x, b.x) - tolerance) / cell); x <= east; x++) {
        for (let y = Math.floor((Math.min(a.y, b.y) - tolerance) / cell); y <= north; y++) {
          const candidates = ends.get(x + ',' + y)
          budget -= 1 + (candidates?.length ?? 0)
          if (budget < 0) throw Error(tooDense)
          if (!candidates) continue
          for (const { way: other, end } of candidates) {
            if (other === way || end.refs > 1) continue
            const snap = project(end.x, end.y, snaps.get(end)?.distance ?? tolerance)
            if (snap) snaps.set(end, snap)
          }
        }
      }
    }
    if (closest) near.push(closest)
  }

  // Project each unmatched endpoint onto at most one other trail. Replace
  // the endpoint with that vertex, never append a straight connector.
  const moved = new Map<NetworkVertex, NetworkVertex>()
  const cuts = new Map<Way, Map<number, NetworkVertex>>()
  function split({ way, index, t }: Hit) {
    const a = way.path[index - 1],
      b = way.path[index]
    if (t === 0 || t === 1) {
      const node = t === 0 ? a : b
      node.refs++
      return node
    }
    // Interpolated starts at a crossing do not join unrelated ways.
    const at = index - 1 + t
    const prior = cuts.get(way)?.get(at)
    if (prior) return prior
    const node: NetworkVertex = {
      point: [a.point[0] + t * (b.point[0] - a.point[0]), a.point[1] + t * (b.point[1] - a.point[1])],
      x: a.x + t * (b.x - a.x),
      y: a.y + t * (b.y - a.y),
      refs: 2,
    }
    if (!cuts.has(way)) cuts.set(way, new Map())
    cuts.get(way)!.set(at, node)
    return node
  }
  for (const [end, hit] of [...snaps].sort((a, b) => a[1].distance - b[1].distance)) {
    if (end.refs > 1 || moved.has(hit.way.path[hit.index - 1]) || moved.has(hit.way.path[hit.index])) continue
    moved.set(end, split(hit))
  }
  const starts = [
    ...new Set(
      near
        .sort((a, b) => a.distance - b.distance)
        .slice(0, maxStarts)
        .map(split)
        .map((node) => moved.get(node) ?? node),
    ),
  ]

  // Keep bends as geometry on each edge. Only a junction, a trail end or
  // the start of a walk needs adjacency lists and search state.
  let id = 0
  const geometry = new Map<number, NetworkEdge>()
  for (const way of ways) {
    const inserts = cuts.get(way)
    if (inserts) {
      const path: NetworkVertex[] = []
      let pos = 0
      for (const [at, node] of [...inserts].sort(([a], [b]) => a - b)) {
        while (pos < at) path.push(way.path[pos++])
        path.push(node)
      }
      way.path = path.concat(way.path.slice(pos))
    }
    let path: NetworkVertex[] = [],
      length = 0,
      area = 0
    for (const original of way.path) {
      const node = moved.get(original) ?? original
      const prev = path.at(-1)
      if (prev === node) continue
      if (prev) {
        length += Math.hypot(node.x - prev.x, node.y - prev.y)
        area += prev.x * node.y - node.x * prev.y
      }
      path.push(node)
      if (node.refs === 1 && original !== way.path.at(-1)) continue
      if (path.length > 1) {
        let sectionId = id
        if (path.length === 2) {
          // Opposite one-way copies in tile buffers must share the exclusion.
          const copy =
            path[1].edges?.find((edge) => edge.path.length === 2 && edge.path[1] === path[0]) ??
            path[0].edges?.find((edge) => edge.path.length === 2 && edge.path[1] === path[1])
          if (copy) sectionId = copy.id
        }
        const add = (route: NetworkVertex[], area: number) => {
          const edges = (route[0].edges ??= [])
          // The same segment can occur in the buffers of adjacent tiles.
          if (route.length === 2 && edges.some((e) => e.path.length === 2 && e.path[1] === route[1])) return
          if (edges.length > 100) throw Error(tooDense)
          const edge: NetworkEdge = {
            id: sectionId,
            path: route,
            length,
            area,
            name: way.name,
            reversible: way.direction === 0,
            ...(way.tag != null ? { tag: way.tag } : {}),
          }
          edges.push(edge)
          if (!geometry.has(edge.id)) geometry.set(edge.id, edge)
        }
        if (way.direction >= 0) add(path, area)
        if (way.direction <= 0) add([...path].reverse(), -area)
        id++
      }
      path = [node]
      length = 0
      area = 0
    }
  }
  return { starts, geometry, origin: [lon, lat] }
}
