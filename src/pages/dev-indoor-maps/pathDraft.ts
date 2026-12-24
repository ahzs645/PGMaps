import groundGrid from './campus-ground.json'
import { outdoorStairs } from './campusPaths'
import { deckBends } from './deckTrace'
import { reviewedDoors, type ApproachPacket, type Candidate } from './entrances'
import proposal from './entrances.json'
import { forestryNode } from './facilityRoutes'
import { northDeck, southDeck } from './outdoorVisibility'
import {
  applyEdits,
  changedPaths,
  edgesByPath,
  isAdded,
  linesOf,
  readEdits,
  type PathEdit,
  type PathEdits,
  type SnowSection,
  type SnowWalk,
  type Walks,
} from './pathEdits'
import { carriedOver, isRoad, sectionsFit, type SnowRoad } from './snow'
import { sportStop } from './sportCentre'
import type { XY } from './walking'

/** What an edit starts from: the reviewed paths, their names, what may not change, and the changes so far. */
export type PathDesk = {
  walks: Walks
  held: Held
  edits: PathEdits
  /** The roads that can have a snow clearing priority. */
  roads?: readonly SnowRoad[]
}
/** Points and stretches that something else is measured from, each with the reason to show. */
export type Held = {
  nodes: Map<string, string>
  edges: Map<string, string>
  /** Path ends at a building. One with a `room` is free once its door is joined to another point. */
  doors: { path: string; node: string; reason: string; room?: string }[]
  entrances: Candidate[]
}
/** Where a drawn point goes: a new place, which can be a doorway, a point that is there, or a new point on a
 * stretch that is there. */
export type Spot = { at: XY; door?: string } | { node: string } | { edge: string; at: XY }

const deckReason = 'The raised walk is modelled from its measured edge.'
export function heldPlaces(walks: Walks, approaches: Pick<ApproachPacket, 'candidates'>): Held {
  const nodes = new Map<string, string>()
  const edges = new Map<string, string>()
  const doors: Held['doors'] = []
  const byId = new Map(walks.edges.map((e) => [e.id, e]))
  const hold = (id: string, reason: string) => {
    const edge = byId.get(id)
    if (!edge) return
    edges.set(id, reason)
    for (const node of [edge.from, edge.to]) nodes.set(node, reason)
  }
  for (const id of [...northDeck, ...southDeck, 'e0298']) hold(id, deckReason)
  for (const edge of walks.edges) {
    if (edge.sourceRoute === 'L11') hold(edge.id, deckReason)
    else if (edge.sourceRoute && outdoorStairs.has(edge.sourceRoute))
      hold(edge.id, 'Each step of these stairs has a measured height.')
  }
  for (const id of Object.keys(deckBends)) nodes.set(id, deckReason)
  const door = (path: string, node: string, name: string, room?: string) => {
    if (walks.nodes[node]) doors.push({ path, node, reason: 'This is where the path meets ' + name + '.', room })
  }
  for (const { trail, target, room } of [...proposal.candidates, ...approaches.candidates])
    door(trail, target, 'the door at ' + room, room)
  door('L16', forestryNode, 'the forestry lab')
  door('L02', sportStop.node, 'the Northern Sport Centre')
  nodes.set(walks.anchors.P01, 'This is the bus shelter.')
  return { nodes, edges, doors, entrances: reviewedDoors(approaches) }
}
/** The doors that still meet the paths where they were reviewed. */
const doorsHeld = ({ held, edits }: PathDesk) =>
  held.doors.filter(({ room }) => !room || !(room in (edits.doors ?? {})))
/** Why a point has to stay where it is. */
export const fixedPoint = (desk: PathDesk, node: string) =>
  doorsHeld(desk).find((d) => d.node === node)?.reason ?? desk.held.nodes.get(node)

const made = new WeakMap<PathEdits, Walks>()
/** The network as it is with the changes. */
export function current({ walks, edits }: PathDesk) {
  let now = made.get(edits)
  if (!now || now.paths !== walks.paths) made.set(edits, (now = applyEdits(walks, edits).walks))
  return now
}
/** A path's lines now, also while it is closed. */
export function pathLinesNow({ walks, edits }: PathDesk, id: string): string[][] {
  const edit = edits.paths[id]
  if (edit === null) return []
  return edit?.lines ?? linesOf(edgesByPath(walks).get(id) ?? [])
}
export function placeOf({ walks, edits }: PathDesk, node: string): XY | undefined {
  return edits.points[node] ?? walks.nodes[node]?.coordinate
}
/** Every path that is, or was, in the network. */
export const allPaths = ({ walks, edits }: PathDesk) => [
  ...new Set([...edgesByPath(walks).keys(), ...changedPaths(edits)]),
]
export const metresOf = (desk: PathDesk, lines: readonly (readonly string[])[]) =>
  lines.reduce(
    (sum, line) =>
      sum + line.slice(1).reduce((s, to, i) => s + apart(desk, placeOf(desk, line[i])!, placeOf(desk, to)!), 0),
    0,
  )
export function apart({ walks: { projection: p } }: PathDesk, a: XY, b: XY) {
  return Math.hypot((b[0] - a[0]) * p.x_m_per_degree, (b[1] - a[1]) * p.y_m_per_degree)
}
/** The place on a stretch nearest to another, how far it is, and whether that is one of its ends. */
export function nearestOn(desk: PathDesk, at: XY, a: XY, b: XY) {
  const { x_m_per_degree: mx, y_m_per_degree: my } = desk.walks.projection
  const dx = (b[0] - a[0]) * mx
  const dy = (b[1] - a[1]) * my
  const t = ((at[0] - a[0]) * mx * dx + (at[1] - a[1]) * my * dy) / (dx * dx + dy * dy) || 0
  const k = Math.max(0, Math.min(1, t))
  const on: XY = [a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1])]
  return { at: on, away: apart(desk, at, on), end: k === 0 || k === 1 }
}
const rounded = ([x, y]: XY): XY => [Number(x.toFixed(8)), Number(y.toFixed(8))]

/** How many other paths and links run through or end at each point. */
function neighbours(desk: PathDesk, node: string, except: string) {
  return current(desk).edges.some((e) => e.sourceRoute !== except && (e.from === node || e.to === node))
}

/** Changes a path, and forgets points that nothing runs through any more. */
function put(
  desk: PathDesk,
  paths: Record<string, PathEdit | null | undefined>,
  points = desk.edits.points,
  renamed?: Map<string, string>,
): PathEdits {
  const next = { ...desk.edits.paths }
  for (const [id, edit] of Object.entries(paths)) {
    if (edit === undefined || (edit && !Object.keys(edit).length)) delete next[id]
    else next[id] = edit
  }
  const edits = { ...desk.edits, points, paths: next }
  const used = pointsUsed({ ...desk, edits })
  const kept = Object.fromEntries(Object.entries(points).filter(([id]) => used.has(id)))
  return refitSnow(desk, { ...edits, points: kept }, renamed)
}
const pointsUsed = (desk: PathDesk) => new Set(allPaths(desk).flatMap((id) => pathLinesNow(desk, id).flat()))
/**
 * The snow clearing sections on the paths as they are now. One goes with the points it runs between, and a path that
 * was taken out keeps its sections for when it is put back. `renamed` says which point another became.
 */
function refitSnow(desk: PathDesk, next: PathEdits, renamed?: ReadonlyMap<string, string>): PathEdits {
  const snow = desk.edits.snow
  if (!snow) return next
  const now = { ...desk, edits: next }
  const used = pointsUsed(now)
  const named = (node: string) => renamed?.get(node) ?? node
  const sections = { ...snow.sections }
  for (const [id, own] of Object.entries(snow.sections)) {
    if (id in snow.walks || !/^[A-Z]/.test(id)) continue
    const lines = pathLinesNow(now, id)
    const before = pathLinesNow(desk, id)
    if (same(lines, before)) continue
    if (!lines.length) {
      if (isAdded(id)) delete sections[id]
      continue
    }
    const place = (node: string | number) => placeOf(now, String(node)) ?? placeOf(desk, String(node))!
    const was = before.length ? before : lines
    const moved = own.map((s) =>
      s.from === undefined ? s : { ...s, from: named(String(s.from)), to: named(String(s.to)) },
    )
    const fitted = carriedOver(
      was.map((l) => l.map(named)),
      moved,
      lines,
      (a, b) => apart(desk, place(a), place(b)),
    )
    if (fitted.length) sections[id] = fitted
    else delete sections[id]
  }
  // A walk that met a point which is gone, or is back where it was, ends where it did.
  const walks = Object.fromEntries(
    Object.entries(snow.walks).map(([id, walk]) => [
      id,
      {
        ...walk,
        line: walk.line.map((at) => {
          if (typeof at !== 'string') return at
          const node = named(at)
          return used.has(node) || same(placeOf(now, node), placeOf(desk, at)) ? node : placeOf(desk, at)!
        }),
      },
    ]),
  )
  const refitted = { walks, sections }
  return { ...next, snow: same(refitted, snow) ? snow : refitted }
}
const withLines = (desk: PathDesk, id: string, lines: string[][]): PathEdit | null => {
  const kept = lines.filter((l) => l.length > 1)
  return kept.length ? { ...desk.edits.paths[id], lines: kept } : null
}

export function movePoint(desk: PathDesk, node: string, at: XY): PathEdits {
  if (fixedPoint(desk, node)) return desk.edits
  return put(desk, {}, { ...desk.edits.points, [node]: rounded(at) })
}
function newNode({ walks, edits }: PathDesk, taken: readonly string[] = []) {
  const used = [...Object.keys(edits.points), ...Object.keys(walks.nodes), ...taken].map((id) => Number(id.slice(1)))
  return 'n' + (Math.max(9000, ...used) + 1)
}
/** Puts a point into every line that runs along this stretch. */
function insert(
  desk: PathDesk,
  edge: string,
  at: XY,
  taken?: readonly string[],
): { edits: PathEdits; node: string } | undefined {
  const found = current(desk).edges.find((e) => e.id === edge)
  if (!found?.sourceRoute || desk.held.edges.has(edge)) return
  const { from, to, sourceRoute: id } = found
  const node = newNode(desk, taken)
  const lines = pathLinesNow(desk, id).map((line) => {
    const i = line.findIndex((n, k) => (n === from && line[k + 1] === to) || (n === to && line[k + 1] === from))
    return i < 0 ? line : [...line.slice(0, i + 1), node, ...line.slice(i + 1)]
  })
  return {
    edits: put(desk, { [id]: withLines(desk, id, lines) }, { ...desk.edits.points, [node]: rounded(at) }),
    node,
  }
}
export function addBend(desk: PathDesk, edge: string, at: XY) {
  return insert(desk, edge, at) ?? { edits: desk.edits, node: undefined }
}

/** Why a point cannot be taken out of a path. */
export function pointHeld(desk: PathDesk, id: string, node: string): string | undefined {
  const reason = fixedPoint(desk, node)
  if (reason) return reason
  const inside = pathLinesNow(desk, id).some((line) => line.slice(1, -1).includes(node))
  if (inside && neighbours(desk, node, id)) return 'Another path meets this one here.'
}
export function removePoint(desk: PathDesk, id: string, node: string): PathEdits {
  if (pointHeld(desk, id, node)) return desk.edits
  const lines = pathLinesNow(desk, id).map((line) => line.filter((n) => n !== node))
  return put(desk, { [id]: withLines(desk, id, lines) })
}
/** Cuts one stretch out. What is left on either side stays the same path. */
export function removeStretch(desk: PathDesk, id: string, edge: string): PathEdits {
  const found = current(desk).edges.find((e) => e.id === edge)
  if (!found || desk.held.edges.has(edge)) return desk.edits
  const lines = pathLinesNow(desk, id).flatMap((line) => {
    const i = line.findIndex(
      (n, k) => (n === found.from && line[k + 1] === found.to) || (n === found.to && line[k + 1] === found.from),
    )
    return i < 0 ? [line] : [line.slice(0, i + 1), line.slice(i + 1)]
  })
  return put(desk, { [id]: withLines(desk, id, lines) })
}

/** Turns drawn spots into points, putting a junction into each path that one lands on. */
function place(desk: PathDesk, spots: readonly Spot[]) {
  let now = desk
  const nodes: string[] = []
  // Nothing runs through these yet, so they wait until a line does.
  const free: PathEdits['points'] = {}
  for (const spot of spots) {
    let node: string | undefined
    if ('node' in spot) node = spot.node
    else if ('edge' in spot) {
      // An earlier point may have split the stretch this one was drawn on.
      const there = current(now).edges.some((e) => e.id === spot.edge) ? spot : spotNear(now, spot.at, 0.05)
      const joined = 'edge' in there ? insert(now, there.edge, there.at, Object.keys(free)) : undefined
      if (joined) now = { ...now, edits: joined.edits }
      node = joined?.node ?? ('node' in there ? there.node : undefined)
    }
    if (!node) {
      node = newNode(now, Object.keys(free))
      free[node] = rounded((spot as { at: XY }).at)
    }
    if (nodes.at(-1) !== node) nodes.push(node)
  }
  now = { ...now, edits: { ...now.edits, points: { ...now.edits.points, ...free } } }
  return { now, nodes }
}
export function nextPath({ edits }: PathDesk) {
  const used = changedPaths(edits).flatMap((id) => (isAdded(id) ? Number(id.slice(1)) : []))
  return 'U' + String(Math.max(0, ...used) + 1).padStart(2, '0')
}
export function addPath(desk: PathDesk, spots: readonly Spot[], name: string): { edits: PathEdits; id?: string } {
  const { now, nodes } = place(desk, spots)
  if (nodes.length < 2) return { edits: desk.edits }
  const id = nextPath(desk)
  return { id, edits: put(now, { [id]: { name, lines: [nodes] } }) }
}
/** Carries a path on from one of its ends. */
export function extendPath(desk: PathDesk, id: string, end: string, spots: readonly Spot[]): PathEdits {
  const { now, nodes } = place(desk, spots)
  const more = nodes[0] === end ? nodes.slice(1) : nodes
  const lines = pathLinesNow(now, id)
  const i = lines.findIndex((l) => l[0] === end || l.at(-1) === end)
  if (!more.length || i < 0) return desk.edits
  const line = lines[i].at(-1) === end ? [...lines[i], ...more] : [...[...more].reverse(), ...lines[i]]
  return put(now, {
    [id]: withLines(
      now,
      id,
      lines.map((l, k) => (k === i ? line : l)),
    ),
  })
}
/** Runs a path from one of its points to another point: on from an end, or as a branch. */
export function reachPoint(desk: PathDesk, id: string, from: string, to: string): PathEdits {
  const lines = pathLinesNow(desk, id)
  if (!lines.some((line) => line.includes(from)) || lines.some((line) => line.includes(to))) return desk.edits
  if (lines.some((line) => line[0] === from || line.at(-1) === from)) return extendPath(desk, id, from, [{ node: to }])
  return put(desk, { [id]: withLines(desk, id, [...lines, [from, to]]) })
}
/** Drops one of a path's own points onto another path, so the two meet. */
export function joinPoint(desk: PathDesk, id: string, node: string, to: Spot): PathEdits {
  if (fixedPoint(desk, node) || neighbours(desk, node, id)) return desk.edits
  if (!('node' in to || 'edge' in to)) return movePoint(desk, node, to.at)
  const { now, nodes } = place(desk, [to])
  const lines = pathLinesNow(now, id).map((line) =>
    line.map((n) => (n === node ? nodes[0] : n)).filter((n, i, all) => n !== all[i - 1]),
  )
  const edits = put(now, { [id]: withLines(now, id, lines) }, now.edits.points, new Map([[node, nodes[0]]]))
  // A door that met this point meets the one it became.
  if (!edits.doors || !Object.values(edits.doors).some((link) => link?.to === node)) return edits
  const doors = Object.entries(edits.doors).map(([room, link]) => [
    room,
    link?.to === node ? { ...link, to: nodes[0] } : link,
  ])
  return { ...edits, doors: Object.fromEntries(doors) }
}

/** Sets what is said of a path. An empty value goes back to what the reviewed file says. */
export function describePath(desk: PathDesk, id: string, patch: Omit<PathEdit, 'lines'>): PathEdits {
  const edit: PathEdit = { ...desk.edits.paths[id], ...patch }
  for (const key of ['name', 'kind', 'closed', 'note'] as const)
    if (!edit[key] && !(key === 'name' && isAdded(id))) delete edit[key]
  return put(desk, { [id]: edit })
}
/** Why a path cannot be closed or taken out. */
export function pathHeld(desk: PathDesk, id: string): string | undefined {
  const { held, walks } = desk
  const door = doorsHeld(desk).find((d) => d.path === id)
  if (door) return door.reason
  const edge = edgesByPath(walks)
    .get(id)
    ?.find((e) => held.edges.has(e.id))
  return edge && held.edges.get(edge.id)
}
export const removePath = (desk: PathDesk, id: string): PathEdits =>
  pathHeld(desk, id) ? desk.edits : put(desk, { [id]: isAdded(id) ? undefined : null })
/**
 * Puts a path back as it was reviewed, with the points it runs through. Paths and doors that were joined to it
 * since then stay joined: where they meet it moves to the nearest place on the reviewed line.
 */
export function revertPath(desk: PathDesk, id: string): PathEdits {
  const { walks, edits, held } = desk
  const own = edgesByPath(walks).get(id) ?? []
  const points = { ...edits.points }
  for (const node of linesOf(own).flat()) delete points[node]
  const paths = { ...edits.paths }
  delete paths[id]
  // Sections of the snow clearing are fitted once, from the line as it was to the line as it will be.
  let now: PathDesk = { ...desk, edits: { ...edits, points, paths, snow: undefined } }
  const renamed = new Map<string, string>()
  let lines = linesOf(own)
  const ran = new Set(pathLinesNow(desk, id).flat())
  const meets = new Set([
    ...allPaths(now).flatMap((other) => (other === id ? [] : pathLinesNow(now, other).flat())),
    ...Object.values(edits.doors ?? {}).flatMap((link) => (link && ran.has(link.to) ? [link.to] : [])),
  ])
  for (const node of meets) {
    if (walks.nodes[node] || !points[node]) continue
    let best: { line: number; after: number; at: XY; away: number } | undefined
    lines.forEach((line, i) =>
      line.slice(1).forEach((to, after) => {
        const from = line[after]
        const fixed = own.some(
          (e) => held.edges.has(e.id) && (e.from === from ? e.to === to : e.from === to && e.to === from),
        )
        const on = !fixed && nearestOn(now, points[node], placeOf(now, from)!, placeOf(now, to)!)
        if (on && (!best || on.away < best.away)) best = { line: i, after, ...on }
      }),
    )
    // A path that had been taken out can only have met what still lies on its line.
    if (!best || !(ran.has(node) || best.away < 0.05)) continue
    const { line, after, at } = best
    const end = lines[line].slice(after, after + 2).find((n) => apart(now, placeOf(now, n)!, at) < 0.05)
    if (end) {
      renamed.set(node, end)
      now = { ...now, edits: samePoint(now.edits, node, end) }
    } else {
      now = { ...now, edits: { ...now.edits, points: { ...now.edits.points, [node]: rounded(at) } } }
      lines = lines.map((l, i) => (i === line ? [...l.slice(0, after + 1), node, ...l.slice(after + 1)] : l))
    }
  }
  const next = refitSnow(desk, put(now, lines.flat().some((n) => !walks.nodes[n]) ? { [id]: { lines } } : {}), renamed)
  return same(next, edits) ? edits : next
}
/** Every line and door that ran to one point runs to another. */
function samePoint(edits: PathEdits, node: string, to: string): PathEdits {
  const paths = Object.entries(edits.paths).map(([id, edit]) => [
    id,
    edit?.lines ? { ...edit, lines: edit.lines.map((l) => l.map((n) => (n === node ? to : n))) } : edit,
  ])
  const doors = Object.entries(edits.doors ?? {}).map(([room, link]) => [
    room,
    link?.to === node ? { ...link, to } : link,
  ])
  return { ...edits, paths: Object.fromEntries(paths), ...(edits.doors && { doors: Object.fromEntries(doors) }) }
}
/** Reviewed paths that only moved are changed too. */
export function touchedPaths(desk: PathDesk) {
  const moved = new Set(Object.keys(desk.edits.points))
  return allPaths(desk).filter(
    (id) => id in desk.edits.paths || pathLinesNow(desk, id).some((l) => l.some((n) => moved.has(n))),
  )
}

export type PathProblem = {
  path?: string
  door?: string
  /** A path, road or walk whose snow clearing is wrong. */
  snow?: string
  message: string
}
const inGrid = ([lng, lat]: XY) => {
  const { west, north, step, columns, rows } = groundGrid
  const x = (lng - west) / step[0]
  const y = (north - lat) / step[1]
  return x > 1 && y > 1 && x < columns - 1 && y < rows - 1
}
/** What has to be put right before the changes can be saved. */
export function pathProblems(desk: PathDesk): PathProblem[] {
  const { walks, edits, held } = desk
  if (edits.trails !== walks.sourceSha256)
    return [{ message: 'These changes were made to another version of the trails.' }]
  const found: PathProblem[] = []
  for (const [node, at] of Object.entries(edits.points)) {
    const path = allPaths(desk).find((id) => pathLinesNow(desk, id).some((l) => l.includes(node)))
    if (!inGrid(at)) found.push({ path, message: 'A point is off the campus map.' })
    const fixed = fixedPoint(desk, node)
    if (fixed) found.push({ path, message: 'A fixed point was moved. ' + fixed })
  }
  const reviewed = edgesByPath(walks)
  const met = new Map<string, string>()
  // The reviewed paths have a few of these already. They are not this edit's to answer for.
  const touched = new Set(touchedPaths(desk))
  const still = new Set(
    walks.edges.filter((e) => !edits.points[e.from] && !edits.points[e.to]).map((e) => [e.from, e.to].sort().join()),
  )
  for (const id of allPaths(desk)) {
    const edit = edits.paths[id]
    if (edit === null && !reviewed.has(id))
      found.push({ path: id, message: 'There is no path ' + id + ' to take out.' })
    if (edit && !reviewed.has(id) && !(isAdded(id) && edit.lines))
      found.push({ path: id, message: 'This path has no line.' })
    if (isAdded(id) && edit && !edit.name?.trim()) found.push({ path: id, message: 'Give this path a name.' })
    if (edit?.closed) continue
    for (const line of pathLinesNow(desk, id))
      line.slice(1).forEach((to, i) => {
        const [a, b] = [placeOf(desk, line[i]), placeOf(desk, to)]
        if (!a || !b) return void found.push({ path: id, message: 'A point of this path is missing.' })
        if (!still.has([line[i], to].sort().join()) && apart(desk, a, b) < 0.05)
          found.push({ path: id, message: 'Two points are in the same place.' })
        const key = [line[i], to].sort().join()
        const other = met.get(key)
        if (other && (touched.has(id) || touched.has(other)))
          found.push({
            path: id,
            message: other === id ? 'This path doubles back on itself.' : 'This runs over ' + other + '.',
          })
        met.set(key, id)
      })
  }
  found.push(...snowProblems(desk))
  if (found.length) return found
  const now = current(desk)
  const ids = new Set(now.edges.map((e) => e.id))
  for (const [id, reason] of held.edges)
    if (!ids.has(id)) found.push({ message: 'A fixed stretch is missing. ' + reason })
  for (const { path, node, reason } of doorsHeld(desk))
    if (!now.edges.some((e) => e.sourceRoute === path && (e.from === node || e.to === node)))
      found.push({ path, message: 'This path no longer reaches its door. ' + reason })
  return [...new Map(found.map((p) => [(p.path ?? '') + p.message, p])).values()]
}

/** Sections and walks of the snow clearing that name something that is not there. */
function snowProblems(desk: PathDesk): PathProblem[] {
  const { snow } = desk.edits
  if (!snow) return []
  const known = new Set(allPaths(desk))
  const roads = desk.roads && new Map(desk.roads.map(({ id, line }) => [id, line.length]))
  const found: PathProblem[] = []
  for (const [id, sections] of Object.entries(snow.sections)) {
    const length = snow.walks[id]?.line.length ?? (roads && roads.get(id))
    const lines = known.has(id) ? pathLinesNow(desk, id) : length ? [Array.from({ length }, (_, i) => i)] : []
    if (isRoad(id) && !roads) continue
    if (!known.has(id) && !length)
      found.push({ snow: id, message: 'Snow clearing is set for ' + id + ', which is not on the map.' })
    // A path that was taken out keeps its sections until it is put back.
    else if (lines.length && !sectionsFit(lines, sections))
      found.push({ snow: id, message: 'A snow clearing section ends at a point that is not there.' })
  }
  for (const [id, { name, line }] of Object.entries(snow.walks)) {
    if (!name.trim()) found.push({ snow: id, message: 'Give this walk a name.' })
    if (line.some((at) => typeof at === 'string' && !placeOf(desk, at)))
      found.push({ snow: id, message: 'A point of this walk is missing.' })
  }
  return found
}

function parts(walks: Walks) {
  const next = new Map<string, string[]>()
  for (const { from, to } of walks.edges) {
    next.set(from, [...(next.get(from) ?? []), to])
    next.set(to, [...(next.get(to) ?? []), from])
  }
  const reached = new Set<string>()
  const pending = [walks.anchors.P01]
  while (pending.length) {
    const node = pending.pop()!
    if (reached.has(node)) continue
    reached.add(node)
    pending.push(...(next.get(node) ?? []))
  }
  return new Set(walks.edges.flatMap((e) => (e.sourceRoute && reached.has(e.from) ? [e.sourceRoute] : [])))
}
/** Paths that cannot be walked to from the bus shelter, other than those that never could. */
export function cutOff(desk: PathDesk): string[] {
  const before = parts(desk.walks)
  const now = current(desk)
  const after = parts(now)
  return [...edgesByPath(now).keys()].filter((id) => !after.has(id) && (before.has(id) || isAdded(id)))
}

/** The nearest point or stretch to a place, within `reach` metres. Points win, so a junction is reused. */
export function spotNear(desk: PathDesk, at: XY, reach: number, except?: { path?: string; node?: string }): Spot {
  const now = current(desk)
  let best: Spot = { at }
  let least = reach
  for (const [node, { coordinate }] of Object.entries(now.nodes)) {
    const away = node === except?.node ? Infinity : apart(desk, at, coordinate)
    if (away <= least) [best, least] = [{ node }, away]
  }
  if ('node' in best) return best
  for (const edge of now.edges) {
    if (!edge.sourceRoute || desk.held.edges.has(edge.id)) continue
    if (except && (edge.sourceRoute === except.path || edge.from === except.node || edge.to === except.node)) continue
    const { at: on, away, end } = nearestOn(desk, at, now.nodes[edge.from].coordinate, now.nodes[edge.to].coordinate)
    if (end) continue
    if (away <= least) [best, least] = [{ edge: edge.id, at: on }, away]
  }
  return best
}

/** A point let go at a place. With `to` it joins what is there, unless other paths already meet at it. */
export function dropPoint(desk: PathDesk, id: string, node: string, at: XY, to?: Spot): PathEdits {
  const joined = to && !('node' in to && to.node === node) ? joinPoint(desk, id, node, to) : desk.edits
  return joined === desk.edits ? movePoint(desk, node, at) : joined
}
/** The ends of a path's lines that it can be carried on from. */
export const endsOf = (desk: PathDesk, id: string) => pathLinesNow(desk, id).flatMap((l) => [l[0], l.at(-1)!])

export function spotPlace(desk: PathDesk, spot: Spot): XY | undefined {
  return 'node' in spot ? placeOf(desk, spot.node) : spot.at
}
/** This editor's own file, nothing for a drawing, or why it cannot be used. */
export function readPaths(desk: PathDesk, text: string): PathEdits | undefined {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw Error('This file could not be read as JSON.')
  }
  const has = (key: string) => typeof value === 'object' && value !== null && key in value
  if (has('groups') && has('sections')) throw Error('This is the office editor’s file. Import it in Edit offices.')
  if (!has('trails')) return undefined
  const edits = readEdits(value)
  if (!edits) throw Error('This file’s path changes could not be read.')
  if (edits.trails !== desk.walks.sourceSha256)
    throw Error('These changes were made to another version of the trails, so they would land in the wrong places.')
  for (const edit of Object.values(edits.paths))
    for (const node of edit?.lines?.flat() ?? [])
      if (!placeOf({ ...desk, edits }, node)) throw Error('A path in this file runs through a point it does not give.')
  // A file from before the snow clearing was kept here says nothing of it.
  return has('snow') ? edits : refitSnow(desk, edits)
}
/** The lines of an imported drawing. `other` counts the shapes that are not lines. */
export function linesIn({ features }: GeoJSON.FeatureCollection, fallback: string) {
  const lines: DrawnLine[] = []
  let other = 0
  for (const { geometry, properties } of features) {
    const parts =
      geometry?.type === 'LineString'
        ? [geometry.coordinates]
        : geometry?.type === 'MultiLineString'
          ? geometry.coordinates
          : []
    if (!parts.length) other++
    const { id, name } = properties ?? {}
    for (const part of parts)
      lines.push({
        ...(typeof id === 'string' && { id }),
        name: (typeof name === 'string' && name.trim().slice(0, 80)) || fallback.slice(0, 80),
        points: part.map(([x, y]) => [x, y]),
      })
  }
  return { lines, other }
}
export type DrawnLine = { id?: string; name: string; points: XY[] }
/**
 * Lines from a drawing (GeoJSON or KML). One with the ID of a path here, as `drawingOf` writes them,
 * is that path redrawn, and what did not move stays as it is. Any other is a new path. Only ends join
 * what is near them, and only within 2 m.
 */
export function importLines(desk: PathDesk, lines: readonly DrawnLine[]) {
  let now = desk
  const added: string[] = []
  const redrawn = new Set<string>()
  let skipped = 0
  const parts = new Map<string, XY[][]>()
  const fresh: DrawnLine[] = []
  const known = new Set(allPaths(desk).filter((id) => pathLinesNow(desk, id).length))
  for (const line of lines) {
    if (line.points.length < 2 || line.points.length > 500 || !line.points.every(inGrid)) skipped++
    else if (line.id && known.has(line.id)) parts.set(line.id, [...(parts.get(line.id) ?? []), line.points])
    else fresh.push(line)
  }
  for (const [id, drawn] of parts) {
    const was = pathLinesNow(now, id)
    // Another program may round a place, but a millimetre is not an edit. A junction comes once with each
    // path at it, so it is compared with where it was before this file: the copy that moved is the edit.
    const near = (node: string, at: XY) => apart(desk, placeOf(desk, node)!, at) < 0.02
    const matched = drawn.map((points, i) => {
      const line = was[i]
      return line?.length === points.length && points.some((at, k) => near(line[k], at)) ? line : undefined
    })
    const before = now.edits
    if (drawn.length === was.length && matched.every(Boolean)) {
      drawn.forEach((points, i) =>
        points.forEach((at, k) => {
          if (!near(was[i][k], at)) now = { ...now, edits: movePoint(now, was[i][k], at) }
        }),
      )
    } else {
      const old = was.flat()
      const lines: string[][] = []
      for (const points of drawn) {
        const spots = points.map((at, i): Spot => {
          const same = old.find((node) => near(node, at))
          if (same) return { node: same }
          return i && i < points.length - 1 ? { at } : spotNear(now, at, 2, { path: id })
        })
        const placed = place(now, spots)
        now = placed.now
        lines.push(placed.nodes)
      }
      now = { ...now, edits: put(now, { [id]: withLines(now, id, lines) }) }
    }
    if (now.edits !== before) redrawn.add(id)
  }
  for (const { name, points } of fresh) {
    const spots = points.map((at, i): Spot => (i && i < points.length - 1 ? { at } : spotNear(now, at, 2)))
    const { edits, id } = addPath(now, spots, name)
    if (!id) skipped++
    else {
      now = { ...now, edits }
      added.push(id)
    }
  }
  return { edits: now.edits, added, redrawn: [...redrawn], skipped }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
/** The paths that two sets of changes leave different. */
export function differentPaths(desk: PathDesk, other: PathEdits) {
  const there = { ...desk, edits: other }
  return [...new Set([...allPaths(desk), ...allPaths(there)])].filter((id) => {
    if (!same(desk.edits.paths[id], other.paths[id])) return true
    return pathLinesNow(desk, id).some((l) => l.some((n) => !same(desk.edits.points[n], other.points[n])))
  })
}
/**
 * Puts the changes from `was` to `now` onto a newer project file. A point or path that both added
 * under one ID gets a new one here. `both` names the paths that both changed.
 */
export function ontoPaths(was: PathEdits, now: PathEdits, file: PathEdits): { edits: PathEdits; both: string[] } {
  const last = (keys: string[]) => Math.max(0, ...keys.map((k) => Number(k.slice(1))))
  const renamed = new Map<string, string>()
  const clash = (part: 'points' | 'paths', letter: string, width: number) => {
    let next = last(Object.keys({ ...now[part], ...file[part] }).filter((k) => k.startsWith(letter)))
    for (const key of Object.keys(now[part])) {
      const mine = letter === 'U' ? isAdded(key) : Number(key.slice(1)) > 9000
      if (mine && !(key in was[part]) && key in file[part] && !same(now[part][key], file[part][key]))
        renamed.set(key, letter + String(++next).padStart(width, '0'))
    }
  }
  clash('points', 'n', 4)
  clash('paths', 'U', 2)
  const named = (key: string) => renamed.get(key) ?? key
  const mine = (edit: PathEdit | null): PathEdit | null =>
    edit?.lines ? { ...edit, lines: edit.lines.map((l) => l.map(named)) } : edit
  const points = { ...file.points }
  const paths = { ...file.paths }
  const both: string[] = []
  for (const key of new Set([...Object.keys(was.points), ...Object.keys(now.points)])) {
    if (same(was.points[key], now.points[key])) continue
    if (now.points[key]) points[named(key)] = now.points[key]
    else delete points[key]
  }
  for (const key of new Set([...Object.keys(was.paths), ...Object.keys(now.paths)])) {
    if (same(was.paths[key], now.paths[key])) continue
    if (!renamed.has(key) && !same(was.paths[key], file.paths[key]) && !same(now.paths[key], file.paths[key]))
      both.push(key)
    if (now.paths[key] === undefined) delete paths[key]
    else paths[named(key)] = mine(now.paths[key])
  }
  // A point taken out of one path can still carry a line the newer file drew.
  for (const edit of Object.values(paths))
    for (const node of edit?.lines?.flat() ?? [])
      if (!points[node] && file.points[node]) points[node] = file.points[node]
  const doors = { ...file.doors }
  for (const room of new Set([...Object.keys(was.doors ?? {}), ...Object.keys(now.doors ?? {})])) {
    const [before, mine, theirs] = [was.doors?.[room], now.doors?.[room], file.doors?.[room]]
    if (same(before, mine)) continue
    if (!same(before, theirs) && !same(mine, theirs)) both.push(room)
    if (mine === undefined) delete doors[room]
    else doors[room] = mine && { ...mine, to: named(mine.to) }
  }
  const edits = { ...file, points, paths, doors: Object.keys(doors).length ? doors : undefined }
  if (!was.snow && !now.snow) return { edits, both }
  const { snow, both: cleared } = ontoSnow(was.snow, now.snow, file.snow, named)
  return { edits: { ...edits, snow }, both: [...both, ...cleared.filter((id) => !both.includes(id))] }
}
/** The same for the snow clearing, a route and a walk at a time. */
function ontoSnow(
  was: PathEdits['snow'],
  now: PathEdits['snow'],
  file: PathEdits['snow'],
  named: (key: string) => string,
) {
  const both: string[] = []
  function merge<T>(part: 'walks' | 'sections', mine: (value: T) => T): Record<string, T> {
    const [a, b, c] = [was, now, file].map((plan) => (plan?.[part] ?? {}) as Record<string, T>)
    const out = { ...c }
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (same(a[key], b[key])) continue
      if (!same(a[key], c[key]) && !same(b[key], c[key])) both.push(key)
      if (b[key] === undefined) delete out[key]
      else out[named(key)] = mine(b[key])
    }
    return out
  }
  const end = (at: string | number | undefined) => (typeof at === 'string' ? named(at) : at)
  const walks = merge<SnowWalk>('walks', (walk) => ({
    ...walk,
    line: walk.line.map((at) => (typeof at === 'string' ? named(at) : at)),
  }))
  const sections = merge<SnowSection[]>('sections', (own) =>
    own.map((s) => (s.from === undefined ? s : { ...s, from: end(s.from), to: end(s.to) })),
  )
  return { snow: { walks, sections }, both }
}

/** The paths as a drawing, for other mapping programs. */
export function drawingOf(desk: PathDesk, nameOf: (id: string) => string): GeoJSON.FeatureCollection {
  const { edges } = current(desk)
  const open = new Set(edges.map((e) => e.sourceRoute))
  return {
    type: 'FeatureCollection',
    features: allPaths(desk)
      .filter((id) => open.has(id))
      .map((id) => {
        const lines = pathLinesNow(desk, id).map((l) => l.map((n) => placeOf(desk, n)!))
        const { kind, note } = desk.edits.paths[id] ?? {}
        return {
          type: 'Feature',
          properties: { id, name: nameOf(id), ...(kind ? { kind } : {}), ...(note ? { note } : {}) },
          geometry:
            lines.length === 1
              ? { type: 'LineString', coordinates: lines[0] }
              : { type: 'MultiLineString', coordinates: lines },
        }
      }),
  }
}

export type PathHistory = { past: PathEdits[]; now: PathEdits; future: PathEdits[]; field?: string }
export const startPaths = (now: PathEdits): PathHistory => ({ past: [], now, future: [] })
/** One step for Undo. Typing on in the same field, and nothing changing, are not. */
export function changePaths({ past, now, field: last }: PathHistory, next: PathEdits, field?: string): PathHistory {
  const same = field !== undefined && field === last
  return { past: same ? past : [...past, now].slice(-100), now: next, future: [], field }
}
export const undoPaths = ({ past, now, future }: PathHistory): PathHistory =>
  past.length ? { past: past.slice(0, -1), now: past.at(-1)!, future: [now, ...future] } : { past, now, future }
export const redoPaths = ({ past, now, future }: PathHistory): PathHistory =>
  future.length ? { past: [...past, now], now: future[0], future: future.slice(1) } : { past, now, future }
