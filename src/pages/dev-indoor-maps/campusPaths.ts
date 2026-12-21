import { simplifyPath } from '../../lib/library/geometry'
import type { TrailPacket, XY } from './walking'

// Edits are explicitly noded, never snapped by proximity. Geometry for the
// snow-removal and motor-vehicle overlays is deliberately absent from this API.
export type CampusPaths = {
  sourceSha256: string
  coordinates: Record<string, XY>
  additions: { id: string; name: string; nodes: string[]; lastEdge?: string; anchor?: string }[]
  nearby: Record<string, number[]>
}
export function revisePaths(original: TrailPacket, patch: CampusPaths): TrailPacket {
  if (patch.sourceSha256 !== original.sourceSha256)
    throw Error('The campus paths need to be realigned with the new trail source.')
  const nodes = { ...original.nodes }
  const anchors = { ...original.anchors }
  for (const [id, coordinate] of Object.entries(patch.coordinates)) nodes[id] = { ...nodes[id], coordinate }
  const { x_m_per_degree: mx, y_m_per_degree: my } = original.projection
  function distance(from: string, to: string) {
    const [x, y] = nodes[from].coordinate
    const [u, v] = nodes[to].coordinate
    return Math.hypot((u - x) * mx, (v - y) * my)
  }
  // The old 35.7 m straight segment crosses the Research Laboratory. Leave
  // L16 reachable via the actual indoor graph and the 04-238 transfer only.
  const edges = original.edges
    .filter((e) => e.assumptionId !== 'M01')
    .map((e) =>
      patch.coordinates[e.from] || patch.coordinates[e.to] ? { ...e, lengthMetres: distance(e.from, e.to) } : e,
    )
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
  return { ...original, review, nodes, anchors, edges }
}

/** Draw continuous stretches with round joins. Keep the exact segment graph for
 * taps, costs, profiles and saved links, including close parallel walks. */
export function pathLines(walks: TrailPacket, hidden?: ReadonlyMap<string, unknown>) {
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
    if (last?.id === id && previous === from && degree.get(from) === 2 && !ends.has(from))
      last.coordinates.push(walks.nodes[to].coordinate)
    else runs.push({ id, coordinates: [walks.nodes[from].coordinate, walks.nodes[to].coordinate] })
    previous = to
  }
  // Only drop bends within 15 cm of the same walk. No ends or junctions move.
  return runs.map(({ id, coordinates }) => ({ id, coordinates: simplifyPath(coordinates, 0.15) }))
}
