import { bearing, reachAt } from './crownProfile'
import type { Crown } from './forestScene'

/** A projected match tests horizontal support only. A return can support overlapping
 * crowns, but it contributes to the count of matched points only once. */
export function crownEvidence(trees: Crown[], points: Int16Array, size: number) {
  if (points.length % 4) throw Error('Incomplete LiDAR return')
  if (!Number.isInteger(size) || size < 1) throw Error('Invalid grid size')
  const first = new Int32Array(size * size).fill(-1)
  const next = new Int32Array(points.length / 4)
  const matched = new Uint8Array(next.length)
  const support = new Uint32Array(trees.length)
  const cell = (v: number) => Math.max(0, Math.min(size - 1, Math.floor(v + size / 2)))
  let tall = 0,
    low = 0
  for (let i = 0; i < next.length; i++) {
    const h = points[4 * i + 3]
    if (h <= 500) {
      if (h >= 50) low++
      continue
    }
    tall++
    const k = cell(points[4 * i + 1] / 100) * size + cell(points[4 * i] / 100)
    next[i] = first[k]
    first[k] = i
  }
  let outside = tall
  trees.forEach(([x, y, , , width, profile], index) => {
    const r = (width / 2) * (profile ? Math.max(...profile.reach) : 1)
    for (let j = cell(y - r); j <= cell(y + r); j++)
      for (let i = cell(x - r); i <= cell(x + r); i++)
        for (let p = first[j * size + i]; p !== -1; p = next[p]) {
          const dx = points[4 * p] / 100 - x,
            dy = points[4 * p + 1] / 100 - y
          const radius = profile ? (reachAt(profile.reach, bearing(dx, dy)) * width) / 2 : r
          if (dx * dx + dy * dy > radius * radius + 1e-5) continue
          support[index]++
          if (!matched[p]) outside--
          matched[p] = 1
        }
  })
  return { matched, support, tall, low, outside, unsupported: support.filter((n) => n === 0).length }
}

/** Compare recorded heights, never distance to a simulated branch. The second
 * survey supplies a 1 m maximum grid (cm, south row first). Skip missing cells. */
export function higherReturns(points: Int16Array, own: Int16Array, other: Int16Array) {
  const size = Math.sqrt(other.length)
  if (other.length !== own.length || !Number.isInteger(size) || !size || points.length % 4)
    throw Error('Invalid survey geometry')
  const higher = new Uint8Array(points.length / 4)
  let count = 0
  for (let i = 0; i < points.length; i += 4) {
    const east = Math.floor(points[i] / 100 + size / 2)
    const north = Math.floor(points[i + 1] / 100 + size / 2)
    if (east < 0 || east >= size || north < 0 || north >= size) continue
    const k = north * size + east
    const h = points[i + 3]
    // Rounding to cm can put a sample across a cell boundary. Reject it if
    // its own survey's maximum cannot support it in the reconstructed cell.
    if (h > own[k] || other[k] < 0 || h - other[k] < 500) continue
    higher[i / 4] = 1
    count++
  }
  return { higher, count }
}
