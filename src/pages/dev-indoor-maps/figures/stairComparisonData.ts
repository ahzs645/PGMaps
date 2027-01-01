import type { RoomStat } from '../campusStatsTypes'
import { reached, roomId, type Reached } from '../campusStatsView'

export interface SlowerTrip {
  walk: Reached
  nosteps: Reached
  extra: number
}

/** Compare the quickest available destination under each setting. It can be a different door. */
export function stairComparison(walks: readonly RoomStat[], avoidingStairs: readonly RoomStat[]) {
  const alternatives = new Map(avoidingStairs.map((r) => [roomId(r.room), r]))
  const slower: SlowerTrip[] = []
  let paired = 0
  let lost = 0
  for (const walk of walks) {
    if (!reached(walk)) continue
    const nosteps = alternatives.get(roomId(walk.room))
    if (!nosteps || !reached(nosteps)) {
      lost++
      continue
    }
    paired++
    // Keep differences under a second. Ignore noise from summing the same legs in a different order.
    const extra = nosteps.seconds - walk.seconds
    if (extra > 1e-9) slower.push({ walk, nosteps, extra })
  }
  slower.sort((a, b) => b.extra - a.extra)
  return { paired, lost, slower }
}
