import { bearing, reachAt } from './crownGeometry'
import type { Crown } from './forestScene'

/** Centimetre XY, elevation, height above local ground. A point has at most one
 * owner. A near tie between plausible crowns is deliberately left unresolved. */
export function assignCrownReturns(
  trees: Crown[],
  points: Int16Array,
  size: number,
  method: 'spatial' | 'nearest' = 'spatial',
) {
  if (points.length % 4 || !Number.isInteger(size) || size < 1) throw Error('Invalid crown geometry')
  const owner = new Int32Array(points.length / 4).fill(-1)
  const candidates: number[][] = Array.from({ length: size * size }, () => [])
  const cell = (v: number) => Math.max(0, Math.min(size - 1, Math.floor(v + size / 2)))
  trees.forEach(([x, y, , , width, profile], t) => {
    const r = (width / 2) * (profile ? Math.max(...profile.reach) : 1)
    for (let j = cell(y - r); j <= cell(y + r); j++)
      for (let i = cell(x - r); i <= cell(x + r); i++) candidates[j * size + i].push(t)
  })
  let assigned = 0,
    ambiguous = 0
  for (let p = 0; p < points.length; p += 4) {
    const x = points[p] / 100,
      y = points[p + 1] / 100,
      z = points[p + 3] / 100
    if (z <= 5) continue
    let best = Infinity,
      next = Infinity,
      stem = -1
    for (const t of candidates[cell(y) * size + cell(x)]) {
      const [east, north, , height, width, profile] = trees[t]
      if (z < 0.25 * height || z > 1.1 * height) continue
      const dx = x - east,
        dy = y - north
      const r = (width / 2) * (profile ? reachAt(profile.reach, bearing(dx, dy)) : 1)
      const d2 = dx * dx + dy * dy
      if (d2 > r * r + 1e-5) continue
      // Normalise by tree size. An echo above the fitted tip has weaker
      // support than one the same vertical distance below it.
      const dz = z - height
      if (method === 'nearest' && d2 < 0.15 ** 2) continue
      const score = method === 'nearest' ? d2 : (d2 + 0.015 * dz * dz + Math.max(0, dz) ** 2) / (height * height)
      if (score < best) {
        next = best
        best = score
        stem = t
      } else next = Math.min(next, score)
    }
    if (stem < 0) continue
    if (method === 'spatial' && next - best <= 0.005 * best) {
      ambiguous++
      continue
    }
    owner[p / 4] = stem
    assigned++
  }
  return { owner, assigned, ambiguous }
}
