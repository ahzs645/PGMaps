/**
 * Ways round an incident. The walking network is copied without the hallways that go through it, and the engine that
 * measures the campus runs on that copy, so a detour is found the same way as any other walk. No DOM.
 */
import { packDeltas, unpackDeltas, type StatsPacket } from '../campusStats'
import type { CampusStats, Nearest, StatPlace, StatPoint, StatProfile, StatWalk } from '../campusStatsTypes'
import type { XY } from '../walking'

export interface Incident extends StatPoint {
  /** Metres kept clear round it. */
  radius: number
}
/** A ring of 24 corners round an incident, in the floor's metres. */
export const ringOf = ({ at: [x, z], radius }: Incident): XY[] =>
  Array.from({ length: 24 }, (_, i) => {
    const angle = (i / 24) * 2 * Math.PI
    return [x + radius * Math.cos(angle), z + radius * Math.sin(angle)]
  })

/** Whether a line comes within an incident's distance. */
export function meets({ at: [x, z], radius }: Incident, points: readonly (readonly number[])[]) {
  if (points.length === 1) return Math.hypot(points[0][0] - x, points[0][1] - z) < radius
  return points.slice(1).some(([bx, bz], i) => {
    const [ax, az] = points[i]
    const [dx, dz] = [bx - ax, bz - az]
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
    return Math.hypot(ax + t * dx - x, az + t * dz - z) < radius
  })
}

export function withoutIncident(data: StatsPacket, incident: Incident): StatsPacket {
  const storey = data.storeys.indexOf(incident.storey)
  const { nodes, edges } = data
  const [xs, zs, from] = [nodes.x, nodes.z, edges.from].map(unpackDeltas)
  const kept = { from: [] as number[], to: [] as number[], length: [] as number[], kind: [] as number[] }
  const via: Record<string, number[]> = {}
  from.forEach((a, i) => {
    const b = a + edges.to[i]
    const flat = edges.via[i] ?? []
    if (nodes.storey[a] === storey || nodes.storey[b] === storey) {
      // Only the end on this floor counts for a climb.
      const line: number[][] = []
      if (nodes.storey[a] === storey) line.push([xs[a] / 1000, zs[a] / 1000])
      for (let k = 0; k < flat.length; k += 3) line.push([flat[k] / 1000, flat[k + 1] / 1000])
      if (nodes.storey[b] === storey) line.push([xs[b] / 1000, zs[b] / 1000])
      if (meets(incident, line)) return
    }
    if (edges.via[i]) via[kept.from.length] = flat
    kept.from.push(a)
    kept.to.push(edges.to[i])
    kept.length.push(edges.length[i])
    kept.kind.push(edges.kind[i])
  })
  const clear = (row: StatsPacket['targets']['exit'][number]) =>
    row[4] !== storey || !meets(incident, [[row[5] / 1000, row[6] / 1000]])
  return {
    ...data,
    edges: { ...kept, from: packDeltas(kept.from), via },
    targets: { ...data.targets, exit: data.targets.exit.filter(clear) },
  }
}

export const passes = (incident: Incident, { line }: Pick<StatWalk, 'line'>) =>
  line.some(({ storey, points }) => storey === incident.storey && meets(incident, points))
export const within = (incident: Incident, { storey, at }: StatPoint) =>
  storey === incident.storey && meets(incident, [at])

export interface WayOut {
  /** The closest ways out that keep clear of the incident. */
  ways: Nearest[]
  /** The way a person would take on any other day, when the incident is on it. */
  usual?: Nearest
  /** The person is inside the cleared area. */
  inside: boolean
}
export function waysOut(
  open: CampusStats,
  around: CampusStats | undefined,
  you: StatPoint,
  incident: Incident | undefined,
  profile: StatProfile,
): WayOut | undefined {
  const usual = open.nearest(you, 'exit', profile, 3)
  if (!incident || !around || !usual) return usual && { ways: usual, inside: false }
  // From inside the area the first thing is to leave it, whatever way that is.
  if (within(incident, you)) return { ways: usual, inside: true }
  const ways = around.nearest(you, 'exit', profile, 3)?.filter((way) => !passes(incident, way)) ?? []
  return { ways, usual: usual[0] && passes(incident, usual[0]) ? usual[0] : undefined, inside: false }
}

export interface RoundStop<T> {
  item: T
  walk: StatWalk
}
/** An order for a round of places: the closest one next, or those that come first in `rank` before the rest. */
export function planRound<T extends { place: StatPlace }>(
  stats: Pick<CampusStats, 'walk'>,
  start: StatPoint,
  items: readonly T[],
  profile: StatProfile,
  rank: (item: T) => number = () => 0,
): { stops: RoundStop<T>[]; missed: T[] } {
  const stops: RoundStop<T>[] = []
  let left = [...items]
  let from = start
  while (left.length) {
    const first = Math.min(...left.map(rank))
    let best: RoundStop<T> | undefined
    for (const item of left) {
      if (rank(item) !== first) continue
      const walk = stats.walk(from, item.place, profile)
      if (walk && (!best || walk.seconds < best.walk.seconds)) best = { item, walk }
    }
    if (!best) {
      // Nothing of this rank can be reached from here. The rest still can.
      const missed = left.filter((item) => rank(item) === first)
      const rest = planRound(
        stats,
        from,
        left.filter((item) => rank(item) !== first),
        profile,
        rank,
      )
      return { stops: [...stops, ...rest.stops], missed: [...missed, ...rest.missed] }
    }
    stops.push(best)
    from = best.item.place
    const done = best.item
    left = left.filter((item) => item !== done)
  }
  return { stops, missed: [] }
}
