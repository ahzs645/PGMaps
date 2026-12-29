import type { Arc } from './network'

/** Seconds to start walking once a gap comes, and the speed across, of the US Highway Capacity Manual 2000. */
const START = 3
const CROSSING_SPEED = 1.2

export type BusyStreet = {
  /** Both directions together. */
  vehiclesAnHour: number
  /** Curb to curb. */
  metres: number
}

/**
 * Mean seconds waited for a gap long enough to cross, with nobody giving way and vehicles arriving
 * at random (Highway Capacity Manual 2000, pedestrians at unsignalised crossings).
 */
export function gapWait({ vehiclesAnHour, metres }: BusyStreet): number {
  const flow = vehiclesAnHour / 3600
  if (!flow) return 0
  const gap = metres / CROSSING_SPEED + START
  return (Math.exp(flow * gap) - flow * gap - 1) / flow
}

/** Mean seconds waited at a signal by someone arriving at any moment. */
export const signalWait = (cycleSeconds: number, walkSeconds: number) =>
  (cycleSeconds - walkSeconds) ** 2 / (2 * cycleSeconds)

/**
 * Adds the wait at busy streets to a network. Half a crossing is charged on each arc between a
 * junction on a busy street and a less busy one: going across pays both halves, joining the street
 * pays one, since the way on is as likely to be on this side as the other, and passing a side street
 * pays nothing.
 *
 * `busy` is how busy each arc's street is, 0 for one with no wait; `wait` gives the seconds to cross
 * a street of that rank at a node.
 */
export function addCrossings(
  nodes: number,
  arcs: Arc[],
  busy: ArrayLike<number>,
  wait: (node: number, rank: number) => number,
): Arc[] {
  const rank = new Uint8Array(nodes)
  arcs.forEach(([from, to], i) => {
    rank[from] = Math.max(rank[from], busy[i])
    rank[to] = Math.max(rank[to], busy[i])
  })
  const half = Float64Array.from(rank, (value, node) => (value ? wait(node, value) / 2 : 0))
  return arcs.map(([from, to, cost], i) => [
    from,
    to,
    cost + (busy[i] < rank[from] ? half[from] : 0) + (busy[i] < rank[to] ? half[to] : 0),
  ])
}
