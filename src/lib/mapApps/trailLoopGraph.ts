// Small, local graph of survey lines. Positions use [longitude, latitude].
// Only exact shared vertices and trail ends can create junctions. A crossing
// in the drawing alone is insufficient evidence of a connection.
export type Point = [number, number]
export type LoopLine = {
  path: Point[]
  name: string
  direction: -1 | 0 | 1
  startClipped?: boolean
  endClipped?: boolean
}
export type LoopSection = {
  // Stable only within a single search graph. Both directions share the ID.
  edges: number[]
  path: Point[]
  name: string
  metres: number
}
export type TrailLoop = {
  path: Point[]
  sections: LoopSection[]
  metres: number
  minutes: number
  startDistance: number
  /** One-way length of the out-and-back access trail, counted twice in metres. */
  approachMetres: number
  names: string[]
}

type Vertex = { point: Point; x: number; y: number; refs: number; edges?: Edge[] }
type Way = Omit<LoopLine, 'path'> & { path: Vertex[] }
type Edge = { id: number; path: Vertex[]; name: string; length: number; area: number; reversible: boolean }
type Choice = { score: number; route: Edge[]; stem: number; metres: number; startDistance: number }
type Hit = { way: Way; index: number; t: number; distance: number }

const tolerance = 4
export const reach = 250
export const maxError = 0.3
export const metresPerMinute = 4000 / 60
const cell = 32
export const tooDense = 'This area has too many trails. Try a shorter loop or fewer layers.'

// Local tangent coordinates keep repeated segment projections inexpensive.
function graph(lines: LoopLine[], [lon, lat]: Point) {
  const dy = (6371000 * Math.PI) / 180,
    dx = dy * Math.cos((lat * Math.PI) / 180)
  const points = new Map<string, Vertex>()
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
  const ends = new Map<string, { way: Way; end: Vertex }[]>()
  const ways = lines.map((line) => ({ ...line, path: line.path.map(vertex) }))
  for (const way of ways) {
    for (const end of [!way.startClipped && way.path[0], !way.endClipped && way.path.at(-1)!]) {
      if (!end) continue
      const key = Math.floor(end.x / cell) + ',' + Math.floor(end.y / cell)
      if (!ends.has(key)) ends.set(key, [])
      ends.get(key)!.push({ way, end })
    }
  }
  const snaps = new Map<Vertex, Hit>()
  const near: Hit[] = []
  let budget = 600000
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
      const hit = project(0, 0, closest?.distance ?? reach)
      if (hit) closest = hit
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
  const moved = new Map<Vertex, Vertex>()
  const cuts = new Map<Way, Map<number, Vertex>>()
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
    const node: Vertex = {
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
        .slice(0, 12)
        .map(split)
        .map((node) => moved.get(node) ?? node),
    ),
  ]

  // Keep bends as geometry on each edge. Only a junction, a trail end or
  // the start of a walk needs adjacency lists and search state.
  let id = 0
  const geometry = new Map<number, Edge>()
  for (const way of ways) {
    const inserts = cuts.get(way)
    if (inserts) {
      const path: Vertex[] = []
      let pos = 0
      for (const [at, node] of [...inserts].sort(([a], [b]) => a - b)) {
        while (pos < at) path.push(way.path[pos++])
        path.push(node)
      }
      way.path = path.concat(way.path.slice(pos))
    }
    let path: Vertex[] = [],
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
        const add = (route: Vertex[], area: number) => {
          const edges = (route[0].edges ??= [])
          // The same segment can occur in the buffers of adjacent tiles.
          if (route.length === 2 && edges.some((e) => e.path.length === 2 && e.path[1] === route[1])) return
          if (edges.length > 100) throw Error(tooDense)
          const edge = { id: sectionId, path: route, length, area, name: way.name, reversible: way.direction === 0 }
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
  return { starts, geometry }
}

// Index each undirected stretch once, including trails outside the suggestions.
// Tile seams and potential starts split edges, but are not trail junctions.
// Count incoming one-way edges too. Direction still belongs to the router.
function networkSections(geometry: Map<number, Edge>) {
  const links = new Map<Vertex, Edge[]>()
  for (const edge of geometry.values()) {
    for (const end of [edge.path[0], edge.path.at(-1)!]) {
      const list = links.get(end)
      if (list) list.push(edge)
      else links.set(end, [edge])
    }
  }
  const used = new Set<number>()
  const sections: LoopSection[] = []
  for (const first of geometry.values()) {
    if (used.has(first.id)) continue
    used.add(first.id)
    const edges = [first.id]
    let metres = first.length
    function extend(start: Vertex) {
      const points: Point[] = []
      let node = start
      while (true) {
        const incident = links.get(node)!
        if (incident.length !== 2) break
        const next = incident.find((edge) => !used.has(edge.id))
        if (!next || next.name !== first.name) break
        used.add(next.id)
        edges.push(next.id)
        metres += next.length
        const path = next.path[0] === node ? next.path : [...next.path].reverse()
        for (let i = 1; i < path.length; i++) points.push(path[i].point)
        node = path.at(-1)!
      }
      return points
    }
    const path = extend(first.path[0])
      .reverse()
      .concat(
        first.path.map((v) => v.point),
        extend(first.path.at(-1)!),
      )
    sections.push({ edges, name: first.name, path, metres })
  }
  return sections
}

export type LoopSearch = {
  (excluded?: readonly LoopSection[], included?: readonly LoopSection[], metres?: number): TrailLoop[]
  sections(): LoopSection[]
}

export function buildLoopSearch(lines: LoopLine[], origin: Point, target: number): LoopSearch {
  const { starts, geometry } = graph(lines, origin)
  if (!starts.length) throw Error('No mapped hiking trail within 250 m. Choose a start closer to a trail.')
  // Resolve edits against this exact graph, never a name or a rendered tile.
  const find: LoopSearch = (excluded = [], included = [], metres = target) => {
    const blocked = new Set(excluded.flatMap((part) => part.edges))
    const required = new Map<number, Edge>()
    for (const part of included) {
      for (const id of part.edges) {
        const edge = geometry.get(id)
        if (!edge || blocked.has(id)) return []
        required.set(id, edge)
      }
    }
    if (required.size > 100) return []
    return search(starts, metres, blocked, required)
  }
  let sections: LoopSection[] | undefined
  find.sections = () => (sections ??= networkSections(geometry))
  return find
}

function search(starts: Vertex[], target: number, excluded: Set<number>, required: Map<number, Edge>): TrailLoop[] {
  const choices = new Map<string, Choice>()
  const route: Edge[] = []
  const seen = new Map<Vertex, number>()
  const maximum = target * (1 + maxError)
  const via = [...required.values()]
  const walked = new Set<number>()
  // Bounded search on the compressed graph. A short shared approach is OK
  // only if every edge of that approach permits the return journey.
  for (const start of starts) {
    const startDistance = Math.hypot(start.x, start.y)
    if (startDistance > reach) continue
    let budget = Math.floor(48000 / starts.length)
    function visit(node: Vertex, total: number, reserve: number, pending: number) {
      budget--
      if (route.length > 100 || total + Math.hypot(start.x - node.x, start.y - node.y) > maximum) return
      // Any order and either legal direction are fine, but every edge in the
      // highlighted section must be traversed before we accept a circuit.
      while (pending < via.length && walked.has(via[pending].id)) pending++
      const stem = seen.get(node)
      if (stem != null) {
        if (pending < via.length) return
        let approach = 0
        for (let i = 0; i < stem; i++) {
          if (!route[i].reversible) return
          approach += route[i].length
        }
        const metres = total + approach
        const error = Math.abs(target - metres)
        if (error > target * maxError || 2 * approach > metres * 0.3) return
        const score = error + 2 * approach + startDistance * 3
        const key = route
          .slice(stem)
          .map((e) => e.id)
          .sort((a, b) => a - b)
          .join(',')
        const prior = choices.get(key)
        if (prior && prior.score <= score) return
        // Reject buffered duplicates or parallel copies masquerading as loops.
        let area = 0
        for (let i = stem; i < route.length; i++) area += route[i].area
        if (Math.abs(area) < (total - approach) * tolerance) return
        choices.set(key, { score, route: [...route], stem, metres, startDistance })
        return
      }
      if (pending < via.length) {
        // Lower bound via a required edge. Save the bounded search budget
        // for branches that can still reach it and get back in time.
        const edge = via[pending]
        const a = edge.path[0],
          b = edge.path.at(-1)!
        const through = (u: Vertex, v: Vertex) =>
          Math.hypot(node.x - u.x, node.y - u.y) + edge.length + Math.hypot(start.x - v.x, start.y - v.y)
        if (total + Math.min(through(a, b), through(b, a)) > maximum) return
      }
      seen.set(node, route.length)
      const back = route.at(-1)?.id
      const next = node.edges?.filter((edge) => edge.id !== back && !excluded.has(edge.id)) ?? []
      // Reserve time for the other branches at the first few junctions.
      // Otherwise one long dead end can exhaust a phone's search budget.
      for (let i = 0; i < next.length && budget > reserve; i++) {
        const edge = next[i]
        const share = Math.max(100, Math.ceil((budget - reserve) / (next.length - i)))
        route.push(edge)
        if (required.has(edge.id)) walked.add(edge.id)
        visit(edge.path.at(-1)!, total + edge.length, Math.max(reserve, budget - share), pending)
        walked.delete(edge.id)
        route.pop()
      }
      seen.delete(node)
    }
    visit(start, 0, 0, 0)
  }
  // A different start or a minor variation of the same walk should not
  // consume the next suggestion. Rank the whole batch in a single traversal.
  const ranked: Choice[] = []
  const used: Set<number>[] = []
  for (const candidate of [...choices.values()].sort((a, b) => a.score - b.score)) {
    const repeated = used.some((ids) => {
      let common = 0
      for (const edge of candidate.route) if (ids.has(edge.id)) common += edge.length
      return common > candidate.metres * 0.85
    })
    if (repeated) continue
    ranked.push(candidate)
    if (ranked.length === 3) break
    used.push(new Set(candidate.route.map((edge) => edge.id)))
  }
  return ranked.map(toLoop)
}

function toLoop({ route, metres, stem, startDistance }: Choice): TrailLoop {
  const path = [route[0].path[0].point]
  const sections: LoopSection[] = []
  for (const [i, edge] of route.entries()) {
    // A tile seam or another potential start can split one trail into tiny
    // edges. Keep them together until a branch, name change or shared stem.
    const last = sections.at(-1)
    const join =
      last &&
      last.name === edge.name &&
      i !== stem &&
      edge.path[0].edges?.every((e) => e.id === route[i - 1].id || e.id === edge.id)
    const part: LoopSection = join ? last : { name: edge.name, edges: [], path: [edge.path[0].point], metres: 0 }
    if (!join) sections.push(part)
    part.edges.push(edge.id)
    part.metres += edge.length
    for (let j = 1; j < edge.path.length; j++) {
      path.push(edge.path[j].point)
      part.path.push(edge.path[j].point)
    }
  }
  for (let i = stem - 1; i >= 0; i--)
    for (let k = route[i].path.length - 2; k >= 0; k--) path.push(route[i].path[k].point)
  const names = [...new Set(route.map((edge) => edge.name).filter(Boolean))]
  const approachMetres = route.slice(0, stem).reduce((total, edge) => total + edge.length, 0)
  return { path, sections, metres, minutes: Math.round(metres / metresPerMinute), startDistance, approachMetres, names }
}
