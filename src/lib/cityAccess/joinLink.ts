import type { Candidate } from './buildOrder'
import { along, lineMetres, metresBetween, type PointIndex } from './geo'
import type { Arc } from './network'
import type { LonLat } from './types'

/** Where a new link touches the streets: each junction it passes and how far along it is, in metres. */
export type Joined = { metres: number; chain: { node: number; at: number }[] }
export type JoinRule = { stepMetres: number; snapMetres: number }

/** What a link needs to know of the streets it meets. */
export type Junctions = {
  points: LonLat[]
  height: ArrayLike<number>
  /** How busy the busiest street at each junction is, 0 for none with a wait. */
  rank: ArrayLike<number>
  /** Half the seconds a link waits to cross there. */
  halfWait: ArrayLike<number>
}

export function joinLink(line: LonLat[], streets: PointIndex, { stepMetres, snapMetres }: JoinRule): Joined {
  const chain: Joined['chain'] = []
  along(line, stepMetres).forEach((point, i) => {
    const node = streets.within(point, snapMetres)[0]?.index
    if (node !== undefined && node !== chain.at(-1)?.node) chain.push({ node, at: i * stepMetres })
  })
  return { metres: lineMetres(line), chain }
}

/** What a link adds to the network. The arcs point away from the destination, like the graph's. */
export function linkCandidate(
  { chain, metres }: Joined,
  { points, height, rank, halfWait }: Junctions,
  { kmh, climbSecondsPerMetre, crossings = 1 }: { kmh: number; climbSecondsPerMetre: number; crossings?: number },
): Candidate {
  const wait = (node: number, own: number) => (rank[node] > own ? crossings * halfWait[node] : 0)
  return {
    km: metres / 1000,
    arcs: chain.slice(1).flatMap(({ node, at }, i): Arc[] => {
      const { node: before, at: from } = chain[i]
      // Never quicker than the straight line, however the snapping fell.
      const riding = Math.max(at - from, metresBetween(points[before], points[node])) / (kmh / 3.6)
      // Between two points on the busy street the link runs along it, and otherwise it crosses.
      const own = Math.min(rank[before], rank[node])
      const seconds = riding + wait(before, own) + wait(node, own)
      const rise = (height[node] - height[before]) * climbSecondsPerMetre
      return [
        [node, before, seconds + Math.max(0, rise)],
        [before, node, seconds + Math.max(0, -rise)],
      ]
    }),
  }
}
