import type { Coordinate } from './surfaceGrid'
const EARTH_M = 6_371_008.8
const RAD = Math.PI / 180

/** Distance from `point` to a polyline, m, on a local equirectangular plane round the point. */
export function distanceToLineM(point: Coordinate, line: readonly Coordinate[]): number {
  const kx = EARTH_M * RAD * Math.cos(point[1] * RAD),
    ky = EARTH_M * RAD
  const local = (c: Coordinate) => [(c[0] - point[0]) * kx, (c[1] - point[1]) * ky] as const
  let best = Infinity
  for (let i = 0; i < line.length; i++) {
    const a = local(line[i])
    if (line.length === 1) return Math.hypot(a[0], a[1])
    if (i === 0) continue
    const b = local(line[i - 1])
    const dx = a[0] - b[0],
      dy = a[1] - b[1],
      length2 = dx * dx + dy * dy
    const t = length2 ? Math.max(0, Math.min(1, -(b[0] * dx + b[1] * dy) / length2)) : 0
    best = Math.min(best, Math.hypot(b[0] + t * dx, b[1] + t * dy))
  }
  return best
}
