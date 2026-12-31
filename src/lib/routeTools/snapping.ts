/**
 * Snapping a route to mapped lines and routing along them. The lines (trails, roads, a plan's other
 * routes) become a `lineNetwork.ts` graph, whose junctions are only shared vertices and line ends,
 * never a crossing in the drawing; a grid index finds the stretch nearest a click; a shortest path
 * joins two snapped points along the graph.
 *
 * What is not on the graph is a straight segment, and says so (`STRAIGHT_LEG_LABEL`). There is no
 * routing across open ground by terrain cost: a line suggested through cliffs or avalanche terrain
 * would be a safety problem (owner decision, December 2026; `docs/route-tools.md`).
 *
 * DOM-free and Hermes-safe.
 */
import { lineBounds, localFrame, segmentMetres, type LngLat, type LocalFrame } from './geometry'
import {
  buildLineNetwork,
  type LineNetwork,
  type NetworkEdge,
  type NetworkLine,
  type NetworkVertex,
} from './lineNetwork'

export type { NetworkLine } from './lineNetwork'

/** What a leg off the mapped lines is called wherever it is shown. */
export const STRAIGHT_LEG_LABEL = 'Not on a mapped trail'
/** Screen distance a click snaps across, in CSS pixels; turn it into metres with `metresPerPixel`. */
export const SNAP_TOLERANCE_PX = 14
/** Index cell size, in metres. */
const CELL_METRES = 100

export interface SnapNetwork {
  readonly network: LineNetwork
  readonly frame: LocalFrame
  /** Every directed copy of each stretch, by id. */
  readonly directed: ReadonlyMap<number, readonly NetworkEdge[]>
  /** Cell key to the stretch ids that pass through it. */
  readonly index: ReadonlyMap<string, readonly number[]>
  readonly edgeCount: number
}

/** A position on the network: a stretch, and how far along its stored geometry. */
export interface Snap {
  edgeId: number
  /** Metres from the start of `network.geometry.get(edgeId)`'s path. */
  along: number
  point: LngLat
  /** From the click to the snapped point. */
  metres: number
  /** True when it landed on a vertex of the line (a junction, a bend or an end). */
  vertex: boolean
  name: string
  tag?: string
}

/**
 * The network over `lines`. Throws the line network's "too many trails" error when the lines are too
 * dense to join; a caller shows it and snaps to nothing.
 */
export function buildSnapNetwork(lines: readonly NetworkLine[]): SnapNetwork {
  const all = lines.flatMap((line) => line.path)
  const bounds = lineBounds(all as LngLat[])
  const origin: LngLat = bounds ? [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2] : [0, 0]
  const network = buildLineNetwork(lines, origin, { maxStarts: 0 })
  const frame = localFrame(origin)
  const directed = new Map<number, NetworkEdge[]>()
  const seen = new Set<NetworkVertex>()
  const visit = (vertex: NetworkVertex) => {
    if (seen.has(vertex)) return
    seen.add(vertex)
    for (const edge of vertex.edges ?? []) {
      const list = directed.get(edge.id)
      if (!list) directed.set(edge.id, [edge])
      else if (!list.includes(edge)) list.push(edge)
    }
  }
  for (const edge of network.geometry.values()) {
    visit(edge.path[0])
    visit(edge.path[edge.path.length - 1])
  }
  const index = new Map<string, number[]>()
  for (const edge of network.geometry.values()) {
    for (let i = 1; i < edge.path.length; i++) {
      const a = edge.path[i - 1]
      const b = edge.path[i]
      const x0 = Math.floor(Math.min(a.x, b.x) / CELL_METRES)
      const x1 = Math.floor(Math.max(a.x, b.x) / CELL_METRES)
      const y0 = Math.floor(Math.min(a.y, b.y) / CELL_METRES)
      const y1 = Math.floor(Math.max(a.y, b.y) / CELL_METRES)
      for (let x = x0; x <= x1; x++)
        for (let y = y0; y <= y1; y++) {
          const key = `${x},${y}`
          const list = index.get(key)
          if (!list) index.set(key, [edge.id])
          else if (list[list.length - 1] !== edge.id) list.push(edge.id)
        }
    }
  }
  return { network, frame, directed, index, edgeCount: network.geometry.size }
}

/** Cumulative local metres along a directed path. */
function pathMetres(path: readonly NetworkVertex[]): number[] {
  const out = [0]
  for (let i = 1; i < path.length; i++)
    out.push(out[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y))
  return out
}

/**
 * The network position nearest `point` within `toleranceMetres`, or null. A vertex of the line
 * within the tolerance wins over a point between vertices that is less than half the tolerance
 * nearer, so a click near a junction lands on it. `accept` limits which stretches may be snapped to.
 */
export function snapToNetwork(
  snap: SnapNetwork,
  point: LngLat,
  toleranceMetres: number,
  accept?: (edge: NetworkEdge) => boolean,
): Snap | null {
  if (!(toleranceMetres > 0)) return null
  const [px, py] = snap.frame.toXY(point)
  const ids = new Set<number>()
  const reach = Math.ceil(toleranceMetres / CELL_METRES)
  const cx = Math.floor(px / CELL_METRES)
  const cy = Math.floor(py / CELL_METRES)
  for (let x = cx - reach; x <= cx + reach; x++)
    for (let y = cy - reach; y <= cy + reach; y++) for (const id of snap.index.get(`${x},${y}`) ?? []) ids.add(id)
  let best: { edge: NetworkEdge; along: number; x: number; y: number; metres: number } | null = null
  let bestVertex: { edge: NetworkEdge; along: number; vertex: NetworkVertex; metres: number } | null = null
  for (const id of ids) {
    const edge = snap.network.geometry.get(id)
    if (!edge || (accept && !accept(edge))) continue
    const cumulative = pathMetres(edge.path)
    for (let i = 1; i < edge.path.length; i++) {
      const a = edge.path[i - 1]
      const b = edge.path[i]
      const vx = b.x - a.x
      const vy = b.y - a.y
      const length2 = vx * vx + vy * vy
      const t = length2 > 0 ? Math.max(0, Math.min(1, ((px - a.x) * vx + (py - a.y) * vy) / length2)) : 0
      const x = a.x + t * vx
      const y = a.y + t * vy
      const metres = Math.hypot(px - x, py - y)
      if (metres <= toleranceMetres && (!best || metres < best.metres))
        best = { edge, along: cumulative[i - 1] + t * Math.sqrt(length2), x, y, metres }
      for (const [vertex, along] of [
        [a, cumulative[i - 1]],
        [b, cumulative[i]],
      ] as const) {
        const d = Math.hypot(px - vertex.x, py - vertex.y)
        if (d <= toleranceMetres && (!bestVertex || d < bestVertex.metres))
          bestVertex = { edge, along, vertex, metres: d }
      }
    }
  }
  if (!best) return null
  const tag = (edge: NetworkEdge) => (edge.tag != null ? { tag: edge.tag } : {})
  if (bestVertex && bestVertex.metres <= best.metres + toleranceMetres / 2) {
    const { edge, along, vertex, metres } = bestVertex
    return { edgeId: edge.id, along, point: vertex.point, metres, vertex: true, name: edge.name, ...tag(edge) }
  }
  return {
    edgeId: best.edge.id,
    along: best.along,
    point: snap.frame.toLngLat(best.x, best.y),
    metres: best.metres,
    vertex: false,
    name: best.edge.name,
    ...tag(best.edge),
  }
}

/** The part of a directed path between two distances along it, as positions. */
function slicePath(path: readonly NetworkVertex[], cumulative: readonly number[], from: number, to: number): LngLat[] {
  const at = (metres: number): LngLat => {
    let i = 1
    while (i < path.length - 1 && cumulative[i] < metres) i++
    const span = cumulative[i] - cumulative[i - 1]
    const t = span > 0 ? Math.max(0, Math.min(1, (metres - cumulative[i - 1]) / span)) : 0
    const a = path[i - 1].point
    const b = path[i].point
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  }
  const out: LngLat[] = [at(from)]
  for (let i = 0; i < path.length; i++) if (cumulative[i] > from && cumulative[i] < to) out.push(path[i].point)
  out.push(at(to))
  return out
}

/** A directed copy's distance for a position measured along the stored geometry. */
function alongCopy(snap: SnapNetwork, copy: NetworkEdge, along: number): number {
  const stored = snap.network.geometry.get(copy.id)!
  return copy.path[0] === stored.path[0] ? along : copy.length - along
}

export interface NetworkRoute {
  path: LngLat[]
  /** Metres along the network, in its local frame. */
  metres: number
  /** The stretches walked, in order (an id may repeat). */
  edgeIds: number[]
  /** Names of the lines walked, in order, each once. */
  names: string[]
  /** The same stretches in the direction walked, each with the part of it walked, in metres along it. */
  steps: RouteStep[]
}

export interface RouteStep {
  edge: NetworkEdge
  from: number
  to: number
}

class MinHeap {
  private items: Array<{ cost: number; vertex: NetworkVertex }> = []
  get size() {
    return this.items.length
  }
  push(cost: number, vertex: NetworkVertex) {
    const items = this.items
    items.push({ cost, vertex })
    let i = items.length - 1
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (items[parent].cost <= items[i].cost) break
      ;[items[parent], items[i]] = [items[i], items[parent]]
      i = parent
    }
  }
  pop() {
    const items = this.items
    const top = items[0]
    const last = items.pop()!
    if (items.length) {
      items[0] = last
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        const r = l + 1
        let m = i
        if (l < items.length && items[l].cost < items[m].cost) m = l
        if (r < items.length && items[r].cost < items[m].cost) m = r
        if (m === i) break
        ;[items[m], items[i]] = [items[i], items[m]]
        i = m
      }
    }
    return top
  }
}

/**
 * The shortest way along the network from one snapped position to another, honouring one-way lines,
 * or null when they are not connected. `maxMetres` bounds the search (a click across a valley should
 * not walk every road in the view). `cost` weighs a stretch by something other than its length (its
 * climb, or that another suggestion already uses it): the cost of walking the whole directed edge, of
 * which a part counts by its share. Never negative; `maxMetres` then bounds the total cost.
 */
export function routeBetween(
  snap: SnapNetwork,
  from: Snap,
  to: Snap,
  options: { maxMetres?: number; cost?: (edge: NetworkEdge) => number } = {},
): NetworkRoute | null {
  const maxMetres = options.maxMetres ?? Infinity
  const weigh = options.cost
  const costOf = (edge: NetworkEdge, metres = edge.length) =>
    weigh ? (edge.length > 0 ? (weigh(edge) * metres) / edge.length : 0) : metres
  const startCopies = snap.directed.get(from.edgeId) ?? []
  const endCopies = snap.directed.get(to.edgeId) ?? []
  let best: { cost: number; finish: () => RouteStep[] } | null = null

  // Both on one stretch, in a direction it may be travelled.
  if (from.edgeId === to.edgeId) {
    for (const copy of startCopies) {
      const a = alongCopy(snap, copy, from.along)
      const b = alongCopy(snap, copy, to.along)
      if (b < a) continue
      const cost = costOf(copy, b - a)
      if (!best || cost < best.cost) best = { cost, finish: () => [{ edge: copy, from: a, to: b }] }
    }
  }

  const dist = new Map<NetworkVertex, number>()
  const previous = new Map<NetworkVertex, { from: NetworkVertex | null; edge: NetworkEdge; entry?: number }>()
  const heap = new MinHeap()
  for (const copy of startCopies) {
    const a = alongCopy(snap, copy, from.along)
    const end = copy.path[copy.path.length - 1]
    const cost = costOf(copy, copy.length - a)
    if (cost < (dist.get(end) ?? Infinity)) {
      dist.set(end, cost)
      previous.set(end, { from: null, edge: copy, entry: a })
      heap.push(cost, end)
    }
  }
  const arrivals = new Map<NetworkVertex, Array<{ copy: NetworkEdge; along: number }>>()
  for (const copy of endCopies) {
    const along = alongCopy(snap, copy, to.along)
    const list = arrivals.get(copy.path[0])
    if (list) list.push({ copy, along })
    else arrivals.set(copy.path[0], [{ copy, along }])
  }
  while (heap.size) {
    const { cost, vertex } = heap.pop()
    if (cost > (dist.get(vertex) ?? Infinity)) continue
    if (best && cost >= best.cost) break
    if (cost > maxMetres) break
    for (const { copy, along } of arrivals.get(vertex) ?? []) {
      const total = cost + costOf(copy, along)
      if (!best || total < best.cost) {
        const reached = vertex
        best = {
          cost: total,
          finish: () => stepsTo(previous, reached, copy, along),
        }
      }
    }
    for (const edge of vertex.edges ?? []) {
      const next = edge.path[edge.path.length - 1]
      const total = cost + costOf(edge)
      if (total < (dist.get(next) ?? Infinity)) {
        dist.set(next, total)
        previous.set(next, { from: vertex, edge })
        heap.push(total, next)
      }
    }
  }
  if (!best || best.cost > maxMetres) return null
  return assemble(best.finish())
}

function stepsTo(
  previous: Map<NetworkVertex, { from: NetworkVertex | null; edge: NetworkEdge; entry?: number }>,
  reached: NetworkVertex,
  last: NetworkEdge,
  along: number,
): RouteStep[] {
  const steps: RouteStep[] = [{ edge: last, from: 0, to: along }]
  let vertex: NetworkVertex | null = reached
  while (vertex) {
    const step = previous.get(vertex)
    if (!step) break
    steps.push({ edge: step.edge, from: step.from == null ? (step.entry ?? 0) : 0, to: step.edge.length })
    vertex = step.from
  }
  return steps.reverse()
}

function assemble(steps: RouteStep[]): NetworkRoute {
  const path: LngLat[] = []
  const names: string[] = []
  let metres = 0
  for (const { edge, from, to } of steps) {
    metres += to - from
    if (edge.name && !names.includes(edge.name)) names.push(edge.name)
    const whole = from === 0 && to === edge.length
    const part = whole ? edge.path.map((v) => v.point) : slicePath(edge.path, pathMetres(edge.path), from, to)
    for (const point of part) {
      const prior = path[path.length - 1]
      if (!prior || prior[0] !== point[0] || prior[1] !== point[1]) path.push(point)
    }
  }
  return { path, metres, edgeIds: steps.map((step) => step.edge.id), names, steps }
}

// --- Legs ------------------------------------------------------------------------------------

/** One stretch of a route between two clicks: along mapped lines, or straight and labelled so. */
export interface RouteLeg {
  path: LngLat[]
  metres: number
  onNetwork: boolean
  /** The lines' names along a network leg, or `STRAIGHT_LEG_LABEL`. */
  label: string
}

/**
 * The leg from `from` to `to`: along the network when both snap within `toleranceMetres` and the
 * network joins them (no longer than `detourFactor` times the straight distance plus 500 m, so a
 * snapped click never sends the route round a whole valley), else a straight line labelled
 * `STRAIGHT_LEG_LABEL`. With no network every leg is straight.
 */
export function planLeg(
  snap: SnapNetwork | null,
  from: LngLat,
  to: LngLat,
  toleranceMetres: number,
  options: { detourFactor?: number } = {},
): RouteLeg {
  const straight = (): RouteLeg => ({
    path: [from, to],
    metres: segmentMetres(from, to),
    onNetwork: false,
    label: STRAIGHT_LEG_LABEL,
  })
  if (!snap) return straight()
  const a = snapToNetwork(snap, from, toleranceMetres)
  const b = snapToNetwork(snap, to, toleranceMetres)
  if (!a || !b) return straight()
  const direct = segmentMetres(a.point, b.point)
  const route = routeBetween(snap, a, b, { maxMetres: direct * (options.detourFactor ?? 4) + 500 })
  if (!route || route.path.length < 2) return straight()
  return {
    path: route.path,
    metres: route.metres,
    onNetwork: true,
    label: route.names.join(', ') || 'Mapped line',
  }
}

/** A route's segments, each marked whether it lies along the network (both ends and its middle within `toleranceMetres`). */
export function networkCoverage(
  snap: SnapNetwork | null,
  line: readonly LngLat[],
  toleranceMetres = 2,
): {
  segments: Array<{ from: LngLat; to: LngLat; onNetwork: boolean; metres: number }>
  onMetres: number
  offMetres: number
} {
  const segments: Array<{ from: LngLat; to: LngLat; onNetwork: boolean; metres: number }> = []
  let onMetres = 0
  let offMetres = 0
  for (let i = 1; i < line.length; i++) {
    const from = line[i - 1]
    const to = line[i]
    const middle: LngLat = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]
    const onNetwork =
      !!snap &&
      [from, middle, to].every((p) => {
        const hit = snapToNetwork(snap, p, toleranceMetres)
        return hit != null && hit.metres <= toleranceMetres
      })
    const metres = segmentMetres(from, to)
    if (onNetwork) onMetres += metres
    else offMetres += metres
    segments.push({ from, to, onNetwork, metres })
  }
  return { segments, onMetres, offMetres }
}
