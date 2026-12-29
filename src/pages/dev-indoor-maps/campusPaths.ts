import { simplifyPath } from '../../lib/library/geometry'
import type { TrailPacket, XY } from './walking'

// Both Agora stairways climb from the court to the upper walk, and the Library's to its own court. Each height
// is the top of the tread or landing at the end of one edge, in metres.
// Keep the same flights straight on both clients and flag them in directions.
export const outdoorStairs = new Map([
  ['W36', [0.126, 2.514, 2.514, 2.64, 4.4, 4.4, 4.4, 4.4]],
  ['W37', [0.215, 3, 3, 3.175, 4.4, 4.4]],
  ['W103', [-0.4, -0.05, 2.45, 2.45, 4.4, 4.4, 4.4]],
])
/** Walks that lie on the terrace from end to end, or climb onto the upper plaza. */
export const terraceWalks = ['W104', 'W105', 'W106', 'W107', 'W108']

// Short flights up from the ground, by edge, so the level part of their path has no warning. Seen in street
// photos: six or seven steps and seven or eight, with handrails. About ten by the pond show on the aerial. Their
// treads are not measured, so they are drawn on the ground.
const stairEdges = new Map([
  ['e3102', "at the library's east door"],
  ['e2402', 'by the Maintenance Building'],
  ['e0035', 'south of McCaffray Hall'],
  ['e8104', 'by the pond'],
  ['e8130', 'by the pond'],
  ['e3003', "at the library's north door"],
  ['e0086', 'at Residence 1'],
  ['e8861', 'west of Building 10'],
  ['e8863', 'west of Building 10'],
  ['e8866', 'by the bins at Residence 2'],
  ['e0109', 'at Residence 2'],
  ['e0282', 'by the greenhouse'],
  ['e0283', 'by the greenhouse'],
  ['e0287', 'west of the Research Laboratory'],
  ['e0288', 'west of the Research Laboratory'],
  ['e0319', 'by Building 20'],
  ['e3705', "at the Teaching Laboratory's west door"],
  ['e8810', 'by the Bioenergy Plant'],
  ['e0247', 'in front of the Teaching Laboratory'],
  ['e8853', "at the Rotunda's upper door"],
])

/** Where a stretch of path has outdoor steps, for a sentence. Nothing where it has none. */
export const stepsAt = (path: string, edges: readonly string[]) =>
  outdoorStairs.has(path)
    ? [path === 'W103' ? "at the Library's court" : 'at the Agora']
    : edges.flatMap((id) => stairEdges.get(id) ?? [])

// Edits are explicitly noded, never snapped by proximity. Geometry for the
// snow-removal and motor-vehicle overlays is deliberately absent from this API.
export type CampusPaths = {
  sourceSha256: string
  coordinates: Record<string, XY>
  /** Trace ends consolidated onto a specific surviving point. */
  joins: Record<string, string>
  additions: { id: string; name: string; nodes: string[]; lastEdge?: string; anchor?: string }[]
  nearby: Record<string, number[]>
}
export function revisePaths(original: TrailPacket, patch: CampusPaths) {
  if (patch.sourceSha256 !== original.sourceSha256)
    throw Error('The campus paths need to be realigned with the new trail source.')
  const nodes = { ...original.nodes }
  const anchors = { ...original.anchors }
  for (const [id, coordinate] of Object.entries(patch.coordinates)) nodes[id] = { ...nodes[id], coordinate }
  // Collapse only the reviewed stubs. A saved tap on a retired node or
  // connector should still take the visitor to the junction it became.
  const redirects = new Map(Object.entries(patch.joins))
  for (const id of redirects.keys()) delete nodes[id]
  const { x_m_per_degree: mx, y_m_per_degree: my } = original.projection
  function distance(from: string, to: string) {
    const [x, y] = nodes[from].coordinate
    const [u, v] = nodes[to].coordinate
    return Math.hypot((u - x) * mx, (v - y) * my)
  }
  // The old 35.7 m straight segment crosses the Research Laboratory. Leave
  // L16 reachable via the actual indoor graph and the 04-238 transfer only.
  const edges: TrailPacket['edges'] = []
  for (const edge of original.edges) {
    if (edge.assumptionId === 'M01') continue
    const from = patch.joins[edge.from] ?? edge.from
    const to = patch.joins[edge.to] ?? edge.to
    if (from === to) {
      redirects.set(edge.id, from)
      // J09 and J10 are now point contacts, with no extra distance to walk.
      if (edge.assumptionId) {
        const node = nodes[from]
        nodes[from] = { ...node, assumptionIds: [...(node.assumptionIds ?? []), edge.assumptionId] }
      }
      continue
    }
    const moved = from !== edge.from || to !== edge.to || patch.coordinates[from] || patch.coordinates[to]
    edges.push(moved ? { ...edge, from, to, lengthMetres: distance(from, to) } : edge)
  }
  for (const branch of patch.additions) {
    anchors[branch.id] = branch.anchor ?? branch.nodes.at(-1)!
    branch.nodes.slice(1).forEach((to, i) => {
      const from = branch.nodes[i]
      edges.push({
        // A branch can rejoin a path whose destination already names another edge.
        id: branch.lastEdge && i === branch.nodes.length - 2 ? branch.lastEdge : 'e' + to.slice(1),
        from,
        to,
        lengthMetres: distance(from, to),
        sourceRoute: branch.id,
        assumptionId: null,
      })
    })
  }
  const review = original.review.map((d) => {
    const nearby = patch.nearby[d.id]
    if (d.id === 'J27')
      return { ...d, nearby, outcome: 'Trimmed at X04', reason: 'Trail 19 ends where it joins Trail 07.' }
    if (d.id === 'X03' || d.id === 'J09' || d.id === 'J10')
      return {
        ...d,
        nearby,
        outcome: 'Accepted for planning',
        reason: 'Trails 05, 06, 07 and 17 meet at one five-way junction west of Building 06.',
      }
    if (d.id === 'M01')
      return {
        ...d,
        nearby,
        outcome: 'Indoor route required',
        reason: 'The proposed line cuts through Building 4. Use campus directions via 04-238 to reach the EFL path.',
      }
    if (d.status !== 'assumed_applied')
      return {
        ...d,
        nearby,
        outcome: d.status === 'superseded' ? 'Duplicate • existing link used' : 'Both paths retained',
      }
    const reason =
      d.id === 'X01'
        ? 'Moved along the distribution path to the Priority 1 sidewalk.'
        : d.id === 'X04'
          ? 'Realigned both traces to meet on the Priority 4 approach.'
          : d.floorSensitive
            ? 'Use this junction for planning only. The bus loop level still needs a site check.'
            : d.kind === 'crossing'
              ? 'Assume these paths meet at the same level.'
              : 'Join the short gap in the tracing.'
    return { ...d, nearby, outcome: 'Accepted for planning', reason }
  })
  return { walks: { ...original, review, nodes, anchors, edges }, redirects }
}

// Preserve the road intersections. L08 runs beside the line of University Way
// at e0166 and e0167, so rounding it there would draw extra crossings.
// W33 keeps to the edge of Campus Ring Road, and W94 is a lane for cars.
const roadEdges = new Set([
  'e0013',
  'e0027',
  'e0031',
  'e0050',
  'e0060',
  'e0068',
  'e0091',
  'e0113',
  'e0115',
  'e0128',
  'e0135',
  'e0142',
  'e0166',
  'e0167',
  'e0196',
  'e0204',
  'e0233',
  'e0271',
  'e0281',
  'e0284',
  'e2201',
  'e2602',
  'e4001',
  'e4101',
  'e4302',
  'e4303',
  'e4304',
  'e4305',
  'e4306',
  'e4307',
  'e4308',
  'e4309',
  'e4310',
  'e4311',
  'e4399',
  'e4999',
  'e5099',
  'e5499',
  'e5503',
  'e6901',
  'e7301',
  'e7399',
  'e8101',
  'e8701',
  'e8703',
  'e8706',
  'e8741',
  'e8742',
  'e8743',
  'e8744',
  'e8745',
  'e8746',
  'e8747',
  'e8748',
  'e8749',
  'e8750',
  'e8780',
  'e8781',
  'e8782',
  'e8783',
  'e8784',
  'e8785',
  'e8786',
  'e8787',
  'e8788',
  'e8789',
  'e8790',
  'e8791',
  'e8792',
  'e8793',
  'e8794',
  'e8795',
])

/** A cubic through the original vertices. The two handles at a bend share
 * a tangent, even when a stop or a crossing splits the line on screen.
 * Continue through a short connector only where there's no choice of exit. */
export function pathCurves({ nodes, edges, projection }: TrailPacket, splitEdge?: string) {
  const { x_m_per_degree: mx, y_m_per_degree: my } = projection
  const curves = new Map<string, XY[]>()
  const incident = new Map<string, TrailPacket['edges']>()
  for (const edge of edges) {
    for (const node of [edge.from, edge.to]) {
      const list = incident.get(node) ?? []
      list.push(edge)
      incident.set(node, list)
    }
  }
  function neighbour(edge: TrailPacket['edges'][number], node: string) {
    const list = incident.get(node)!
    const other = list.find(
      (e) => e !== edge && (list.length === 2 || (e.sourceRoute && e.sourceRoute === edge.sourceRoute)),
    )
    if (other && other.id !== splitEdge) return nodes[other.to === node ? other.from : other.to].coordinate
  }
  function handle(a: XY, b: XY, other?: XY): XY {
    const x = (b[0] - a[0]) * mx
    const y = (b[1] - a[1]) * my
    const length = Math.hypot(x, y)
    if (!other || !length) return [x / 3, y / 3]
    const u = (a[0] - other[0]) * mx
    const v = (a[1] - other[1]) * my
    const adjacent = Math.hypot(u, v)
    if (!adjacent) return [x / 3, y / 3]
    const dx = x / length + u / adjacent
    const dy = y / length + v / adjacent
    const norm = Math.hypot(dx, dy)
    if (norm < 1) return [x / 3, y / 3] // Keep switchbacks sharp.
    // The interior Bézier weights sum to at most 3/4. Limiting each
    // handle's perpendicular offset to 80 cm bounds the curve to 60 cm.
    const sine = Math.abs(dx * y - dy * x) / (norm * length)
    const scale = Math.min(length / 3, adjacent / 3, sine ? 0.8 / sine : Infinity) / norm
    return [dx * scale, dy * scale]
  }
  for (const edge of edges) {
    const { id, from, to } = edge
    if (id === splitEdge || edge.straight || roadEdges.has(id)) continue
    // The straight flights meet at landings. Match the 3D strip on Field and in route previews.
    if (stepsAt(edge.sourceRoute ?? '', [id]).length) continue
    const before = neighbour(edge, from)
    const after = neighbour(edge, to)
    if (!before && !after) continue
    const a = nodes[from].coordinate
    const b = nodes[to].coordinate
    const [x, y] = handle(a, b, before)
    const [u, v] = handle(b, a, after)
    const line: XY[] = [a]
    for (let k = 1; k < 12; k++) {
      const t = k / 12
      const s = 1 - t
      const w = t * t * (3 - 2 * t)
      line.push([
        a[0] + w * (b[0] - a[0]) + (3 * s * t * (s * x + t * u)) / mx,
        a[1] + w * (b[1] - a[1]) + (3 * s * t * (s * y + t * v)) / my,
      ])
    }
    line.push(b)
    // Simplification only removes samples, so the two-coordinate tuples are preserved.
    const reduced = simplifyPath(line, 0.02) as XY[]
    if (reduced.length > 2) curves.set(id, reduced)
  }
  return curves
}

/** Clip the drawn line at fractions of the original straight edge. The
 * handles point forward and occupy at most a third of the edge, so these
 * projected fractions increase along the curve. */
export function curveSection(curve: XY[], from: number, to: number, projection: TrailPacket['projection']): XY[] {
  if (from > to) return curveSection(curve, to, from, projection).slice().reverse()
  if (from === 0 && to === 1) return curve
  const { x_m_per_degree: mx, y_m_per_degree: my } = projection
  const a = curve[0],
    b = curve.at(-1)!
  const dx = (b[0] - a[0]) * mx * mx,
    dy = (b[1] - a[1]) * my * my
  const d = (b[0] - a[0]) * dx + (b[1] - a[1]) * dy
  const out: XY[] = []
  let low = 0
  for (let i = 1; i < curve.length; i++) {
    const p = curve[i - 1],
      q = curve[i]
    const high = ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / d
    const at = (t: number): XY => {
      const w = (t - low) / (high - low)
      return [p[0] + w * (q[0] - p[0]), p[1] + w * (q[1] - p[1])]
    }
    if (low <= from && from < high) out.push(at(from))
    if (from < high && high < to) out.push(q)
    if (high >= to) {
      out.push(at(to))
      break
    }
    low = high
  }
  return out
}

/** Draw continuous stretches. Preserve the exact graph for distances,
 * profiles and saved links, including close parallel walks. */
export function pathLines(
  { walks, curves }: { walks: TrailPacket; curves: ReadonlyMap<string, XY[]> },
  hidden?: ReadonlyMap<string, unknown>,
) {
  const ends = new Set(Object.values(walks.anchors))
  const degree = new Map<string, number>()
  for (const { from, to } of walks.edges) {
    for (const id of [from, to]) degree.set(id, (degree.get(id) ?? 0) + 1)
  }
  const runs: { id: string; coordinates: XY[] }[] = []
  let previous: string | undefined
  for (const edge of walks.edges) {
    if (hidden?.has(edge.id)) {
      previous = undefined
      continue
    }
    const { from, to } = edge
    const id = edge.sourceRoute ?? edge.assumptionId!
    const last = runs.at(-1)
    const line = curves.get(edge.id) ?? [walks.nodes[from].coordinate, walks.nodes[to].coordinate]
    if (last?.id === id && previous === from && degree.get(from) === 2 && !ends.has(from))
      last.coordinates.push(...line.slice(1))
    else runs.push({ id, coordinates: [...line] })
    previous = to
  }
  return runs
}
