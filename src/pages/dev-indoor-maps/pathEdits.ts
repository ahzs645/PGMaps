import type { PathEdits } from './pathEditsFile'
import type { TrailPacket, XY } from './walking'

export * from './pathEditsFile'

export type Walks = TrailPacket
type Edge = TrailPacket['edges'][number]
/** Stretches of the reviewed paths that the edits replaced, for links saved to a place on one. */
export type Retired = Map<string, { path: string; from: XY; to: XY }>

export const changedPaths = (edits: PathEdits) => Object.keys(edits.paths)
export const isAdded = (id: string) => /^U\d+$/.test(id)
/** Edges made by an edit are named after both their ends, so the same edit always gives the same name. */
export const edgeBetween = (from: string, to: string) => 'e' + from.slice(1) + to.slice(1)
const pair = (a: string, b: string) => (a < b ? a + '|' + b : b + '|' + a)

/** Each path's own edges, in the order it runs. */
export function edgesByPath(walks: Walks) {
  const byPath = new Map<string, Edge[]>()
  for (const edge of walks.edges) {
    if (!edge.sourceRoute) continue
    const list = byPath.get(edge.sourceRoute)
    if (list) list.push(edge)
    else byPath.set(edge.sourceRoute, [edge])
  }
  return byPath
}
/** The points of a run of edges. A new line starts where one edge does not begin at the last one's end. */
export function linesOf(edges: readonly Edge[]) {
  const lines: string[][] = []
  for (const { from, to } of edges) {
    const line = lines.at(-1)
    if (line?.at(-1) === from) line.push(to)
    else lines.push([from, to])
  }
  return lines
}

/** The reviewed network with the edits in it. Without any it is the same object. */
export function applyEdits(walks: Walks, edits?: PathEdits): { walks: Walks; retired: Retired } {
  const retired: Retired = new Map()
  if (!edits || (!changedPaths(edits).length && !Object.keys(edits.points).length)) return { walks, retired }
  if (edits.version !== 1 || edits.trails !== walks.sourceSha256)
    throw Error('The path changes were made to another version of the campus trails.')
  const nodes = { ...walks.nodes }
  for (const [id, coordinate] of Object.entries(edits.points)) nodes[id] = { ...nodes[id], coordinate }
  const { x_m_per_degree: mx, y_m_per_degree: my } = walks.projection
  function between(from: string, to: string) {
    if (!nodes[from] || !nodes[to]) throw Error('A path runs through a point that is missing.')
    const [x, y] = nodes[from].coordinate
    const [u, v] = nodes[to].coordinate
    return Math.hypot((u - x) * mx, (v - y) * my)
  }
  const placed = (edge: Edge) =>
    edits.points[edge.from] || edits.points[edge.to] ? { ...edge, lengthMetres: between(edge.from, edge.to) } : edge
  const own = edgesByPath(walks)
  const anchors = { ...walks.anchors }
  const edges: Edge[] = []
  function put(id: string, reviewed: readonly Edge[] = []) {
    const edit = edits!.paths[id]
    const gone = edit === null || edit?.closed
    if (!gone && !edit?.lines) return void edges.push(...reviewed.map(placed))
    const lines = gone ? [] : edit!.lines!
    const known = new Map(reviewed.map((e) => [pair(e.from, e.to), e]))
    for (const line of lines)
      line.slice(1).forEach((to, i) => {
        const from = line[i]
        const kept = known.get(pair(from, to))
        known.delete(pair(from, to))
        edges.push(
          kept
            ? placed(kept)
            : {
                id: edgeBetween(from, to),
                from,
                to,
                lengthMetres: between(from, to),
                sourceRoute: id,
                assumptionId: null,
                // Replaces a measured stretch. Rounding it could swing it over a road it was drawn beside.
                ...(reviewed.length ? { straight: true } : {}),
              },
        )
      })
    for (const { id: edge, from, to } of known.values())
      retired.set(edge, { path: id, from: walks.nodes[from].coordinate, to: walks.nodes[to].coordinate })
    if (!lines.length) delete anchors[id]
    else if (!lines.flat().includes(anchors[id])) anchors[id] = lines.at(-1)!.at(-1)!
  }
  const done = new Set<string>()
  for (const edge of walks.edges) {
    const id = edge.sourceRoute
    if (!id) edges.push(placed(edge))
    else if (!done.has(id)) {
      done.add(id)
      put(id, own.get(id))
    }
  }
  for (const id of changedPaths(edits)) if (!done.has(id)) put(id)
  // A short link joins two paths. Once one of them is gone it leads nowhere.
  // The bus shelter is a point of its own, reached by one.
  const used = new Set([...edges.flatMap((e) => (e.sourceRoute ? [e.from, e.to] : [])), anchors.P01])
  const joined = edges.filter((e) => e.sourceRoute || (used.has(e.from) && used.has(e.to)))
  const kept = new Set([...joined.flatMap((e) => [e.from, e.to]), ...Object.values(anchors)])
  for (const id of Object.keys(nodes)) if (!kept.has(id)) delete nodes[id]
  return { walks: { ...walks, nodes, anchors, edges: joined }, retired }
}
