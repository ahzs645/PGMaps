import { distanceToLineM } from './distanceToLine'
import type { Coordinate } from './surfaceGrid'

export interface StreamObservation {
  id: string
  date: string
  coordinate: Coordinate
  channelWidthM: number
}
interface Site {
  coordinate: Coordinate
  chainage: number
}
export const REVIEW_DISTANCE_M = 15
/** Proximity in both station and plan view. Keep all observations and prices independent. */
export function crossingProximity(terrain: readonly Site[], mapped: readonly Site[]) {
  const matches = terrain.map((c) =>
    mapped.flatMap((m, i) =>
      Math.abs(c.chainage - m.chainage) <= REVIEW_DISTANCE_M &&
      distanceToLineM(c.coordinate, [m.coordinate]) <= REVIEW_DISTANCE_M
        ? [i]
        : [],
    ),
  )
  const uses = new Map<number, number>()
  for (const list of matches) for (const i of list) uses.set(i, (uses.get(i) ?? 0) + 1)
  return matches.map((indices) => {
    if (!indices.length) return { kind: 'terrain-only' } as const
    if (indices.length !== 1 || uses.get(indices[0]) !== 1) return { kind: 'ambiguous' } as const
    return { kind: 'nearby', index: indices[0] } as const
  })
}
