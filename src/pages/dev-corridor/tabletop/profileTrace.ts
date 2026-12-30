import type { Profile } from './measures'

type Station = Profile['points'][number]

/** The profile splits at each bend and triangle edge. Interpolating by plan distance
 * respects the geometry and keeps holes between supported sections open. */
export function stationAt(profile: Profile, distance: number): Station {
  const { points, length } = profile
  if (distance <= 0) return points[0]
  if (distance >= length) return points[points.length - 1]
  let left = 0,
    right = points.length - 1
  while (right - left > 1) {
    const mid = (right + left) >> 1
    if (points[mid].x < distance) left = mid
    else right = mid
  }
  const a = points[left],
    b = points[right]
  if (b.x === distance) return b
  const t = (distance - a.x) / (b.x - a.x)
  return {
    x: distance,
    y: a.y === null || b.y === null ? null : a.y + (b.y - a.y) * t,
    at: [a.at[0] + (b.at[0] - a.at[0]) * t, a.at[1] + (b.at[1] - a.at[1]) * t],
  }
}

/** Traverse once over a presentation interval. This is independent of real travel time. */
export function traceDistance(length: number, start: number, elapsedMs: number) {
  return Math.min(length, start + (length * elapsedMs) / 18_000)
}
