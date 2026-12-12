import { distanceKm } from '@/lib/geo'
import type { LngLat } from '@/lib/geo/mapSketch'

/** Manual edits only. Use the closest existing vertex in a five metre radius. */
export function snapVertex(p: LngLat, saved: Iterable<{ points: LngLat[] }>) {
  let best = 0.005,
    result = p
  for (const shape of saved)
    for (const q of shape.points) {
      if (Math.abs(q[1] - p[1]) > 0.00005) continue
      const distance = distanceKm(p, q)
      if (distance <= best) {
        best = distance
        result = q
      }
    }
  return result
}
function side(a: LngLat, b: LngLat, p: LngLat) {
  return Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]))
}
function intersects(a: LngLat, b: LngLat, c: LngLat, d: LngLat) {
  for (const i of [0, 1])
    if (Math.min(a[i], b[i]) > Math.max(c[i], d[i]) || Math.min(c[i], d[i]) > Math.max(a[i], b[i])) return false
  return side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0
}
/** Open rings. Keep previously saved invalid drafts loadable for correction. */
export function geometryError({ points: p, kind }: { points: LngLat[]; kind: string }) {
  if (kind !== 'polygon' && kind !== 'line') return
  const n = p.length
  const seen = new Set<string>()
  for (let i = 0; i < n; i++) {
    const id = p[i].join(',')
    if (kind === 'polygon' ? seen.has(id) : p[i - 1]?.join(',') === id)
      return 'Vertex ' + (i + 1) + ' repeats another vertex.'
    seen.add(id)
  }
  if (kind !== 'polygon' || n < 3) return
  for (let i = 0; i < n; i++) {
    const a = p[i],
      b = p[(i + 1) % n],
      c = p[(i + 2) % n]
    if (!side(a, b, c) && (a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1]) > 0)
      return 'Polygon edges overlap.'
    for (let j = i + 2; j < n; j++)
      if (!(i === 0 && j === n - 1) && intersects(a, b, p[j], p[(j + 1) % n]))
        return 'Polygon edges ' + (i + 1) + ' and ' + (j + 1) + ' cross.'
  }
}
