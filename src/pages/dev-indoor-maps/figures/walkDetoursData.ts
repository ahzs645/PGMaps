import type { StatPlace } from '../campusStatsTypes'
import type { Reached } from '../campusStatsView'

export interface Detour {
  room: StatPlace
  nearest: StatPlace
  /** Horizontal span and walking distance, both in metres. */
  x: number
  y: number
}

/** Keep one point per room, even when two rooms use the same stop. The biggest difference comes first. */
export function walkDetours(rooms: readonly Reached[]) {
  const points = rooms.flatMap(({ room, nearest, metres: y, straightMetres: x, floors }): Detour[] =>
    nearest &&
    floors === 0 &&
    room.storey === nearest.storey &&
    x !== undefined &&
    Number.isFinite(x + y) &&
    x >= 0 &&
    y >= 0
      ? [{ room, nearest, x, y }]
      : [],
  )
  points.sort((a, b) => b.y - b.x - (a.y - a.x))
  const twice = points.filter(({ x, y }) => x > 0 && y >= 2 * x).length
  const end = points.reduce((high, p) => Math.max(high, p.x, p.y), 1)
  return { points, twice, limit: Math.ceil(end * 1.04) }
}
