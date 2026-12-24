/**
 * Several distinct ways along the mapped lines between two places, for a person to choose between
 * (shortest, least climb, fastest). Only the network's own lines are walked: no way over open ground
 * is ever suggested (`docs/route-tools.md`).
 *
 * The shortest way comes first, then the ways that trade distance for less climb, then ways found
 * after making the stretches already suggested dearer. A way that mostly repeats an earlier one, or
 * that is far longer than the shortest, is left out.
 *
 * DOM-free and Hermes-safe.
 */
import type { NetworkEdge } from './lineNetwork'
import { routeBetween, snapToNetwork, type NetworkRoute, type Snap, type SnapNetwork } from './snapping'
import type { LngLat } from './geometry'

export interface AlternativeOptions {
  /** Metres climbed walking a whole directed stretch; leave out when no heights are known. */
  climbOf?: (edge: NetworkEdge) => number
  /** At most this many ways. */
  count?: number
  /** Longest way kept, as a multiple of the shortest (plus 500 m, so a short walk still has choices). */
  detour?: number
  /** A way sharing more than this share of its length with an earlier one is not another choice. */
  overlap?: number
}

/** Metres of extra walking worth taking to save a metre of climb: a little, a lot, almost anything. */
const CLIMB_WEIGHTS = [10, 40, 150]
const PENALTY_ROUNDS = 8
/** Each time a stretch has been suggested it costs this much more in the next round. */
const PENALTY = 1.6

export function alternativeRoutes(
  snap: SnapNetwork,
  from: Snap,
  to: Snap,
  options: AlternativeOptions = {},
): NetworkRoute[] {
  const count = options.count ?? 6
  const shared = options.overlap ?? 0.8
  const shortest = routeBetween(snap, from, to)
  if (!shortest || shortest.path.length < 2) return []
  const longest = shortest.metres * (options.detour ?? 2.5) + 500
  const found = [shortest]
  const climbs = new Map<NetworkEdge, number>()
  const climb = (edge: NetworkEdge) => {
    let value = climbs.get(edge)
    if (value == null) climbs.set(edge, (value = Math.max(0, options.climbOf?.(edge) ?? 0)))
    return value
  }
  function consider(route: NetworkRoute | null) {
    if (!route || found.length >= count || route.metres > longest || route.path.length < 2) return
    if (!found.some((other) => overlapMetres(route, other) > route.metres * shared)) found.push(route)
  }
  if (options.climbOf)
    for (const weight of CLIMB_WEIGHTS)
      consider(routeBetween(snap, from, to, { cost: (edge) => edge.length + weight * climb(edge) }))
  const uses = new Map<number, number>()
  const mark = (route: NetworkRoute) => {
    for (const id of new Set(route.edgeIds)) uses.set(id, (uses.get(id) ?? 0) + 1)
  }
  found.forEach(mark)
  for (let round = 0; round < PENALTY_ROUNDS && found.length < count; round++) {
    // Alternate plain distance with distance and climb, so both kinds of choice turn up.
    const weight = options.climbOf && round % 2 ? CLIMB_WEIGHTS[0] : 0
    const route = routeBetween(snap, from, to, {
      cost: (edge) => (edge.length + (weight ? weight * climb(edge) : 0)) * PENALTY ** (uses.get(edge.id) ?? 0),
    })
    if (!route) break
    consider(route)
    mark(route)
  }
  return found
}

/** Metres of `route` walked on stretches `other` also walks, in either direction. */
function overlapMetres(route: NetworkRoute, other: NetworkRoute): number {
  const ids = new Set(other.edgeIds)
  let metres = 0
  for (const { edge, from, to } of route.steps) if (ids.has(edge.id)) metres += to - from
  return metres
}

/** Which connected part of the network each stretch belongs to. */
function connectedParts(snap: SnapNetwork): Map<number, number> {
  const parents = new Map<object, object>()
  const find = (vertex: object): object => {
    let root = vertex
    while (parents.get(root) !== undefined && parents.get(root) !== root) root = parents.get(root)!
    while (vertex !== root) {
      const next = parents.get(vertex)!
      parents.set(vertex, root)
      vertex = next
    }
    return root
  }
  const edges = [...snap.network.geometry.values()]
  for (const edge of edges) {
    const a = edge.path[0]
    const b = edge.path[edge.path.length - 1]
    if (!parents.has(a)) parents.set(a, a)
    if (!parents.has(b)) parents.set(b, b)
    parents.set(find(a), find(b))
  }
  const numbers = new Map<object, number>()
  const parts = new Map<number, number>()
  for (const edge of edges) {
    const root = find(edge.path[0])
    if (!numbers.has(root)) numbers.set(root, numbers.size)
    parts.set(edge.id, numbers.get(root)!)
  }
  return parts
}

/**
 * Where two places join the network: on the same connected part of it, so an isolated path beside a
 * parking lot does not hide the trail system behind it. Pairs come nearest first; empty when no part
 * is within `toleranceMetres` of both.
 */
export function joiningSnaps(
  snap: SnapNetwork,
  from: LngLat,
  to: LngLat,
  toleranceMetres: number,
): { from: Snap; to: Snap }[] {
  const parts = connectedParts(snap)
  const near = (point: LngLat) => {
    const hits = new Map<number, Snap>()
    for (;;) {
      const hit = snapToNetwork(snap, point, toleranceMetres, (edge) => !hits.has(parts.get(edge.id)!))
      if (!hit) return hits
      hits.set(parts.get(hit.edgeId)!, hit)
    }
  }
  const starts = near(from)
  const ends = near(to)
  return [...starts]
    .flatMap(([part, start]) => {
      const end = ends.get(part)
      return end ? [{ from: start, to: end }] : []
    })
    .sort((a, b) => a.from.metres + a.to.metres - (b.from.metres + b.to.metres))
}
