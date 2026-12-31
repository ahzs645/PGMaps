import type { XY } from '../city/sceneData'
import type { Style } from './model'

type Box = [number, number, number, number]
/** Intersect each segment with a box or an origin-centred circle. Keep separate fragments
 * when the original line goes outside, including a segment whose two ends both lie outside. */
export function clipPath(points: XY[], extent: Box | number): XY[][] {
  const paths: XY[][] = []
  let last: XY[] = []
  for (let j = 1; j < points.length; j++) {
    const a = points[j - 1],
      b = points[j]
    const x = a[0],
      z = a[1],
      dx = b[0] - x,
      dz = b[1] - z
    let lo = 0,
      hi = 1
    if (!dx && !dz) continue
    if (typeof extent === 'number') {
      const length = dx * dx + dz * dz
      const proj = x * dx + z * dz
      const disc = proj * proj - length * (x * x + z * z - extent * extent)
      if (disc <= 0) continue
      const delta = Math.sqrt(disc)
      lo = Math.max(lo, (-proj - delta) / length)
      hi = Math.min(hi, (-proj + delta) / length)
    } else {
      for (let i = 0; i < 2; i++) {
        const d = b[i] - a[i]
        if (!d) {
          if (a[i] < extent[i] || a[i] > extent[i + 2]) lo = 2
          continue
        }
        const u = (extent[i] - a[i]) / d,
          v = (extent[i + 2] - a[i]) / d
        lo = Math.max(lo, Math.min(u, v))
        hi = Math.min(hi, Math.max(u, v))
      }
    }
    if (hi - lo < 1e-10) continue
    const start: XY = lo === 0 ? a : [x + dx * lo, z + dz * lo]
    const end: XY = hi === 1 ? b : [x + dx * hi, z + dz * hi]
    const previous = last.at(-1)
    if (!previous || Math.hypot(previous[0] - start[0], previous[1] - start[1]) > 1e-9) {
      last = [start]
      paths.push(last)
    }
    last.push(end)
  }
  return paths
}
export const siteExtent = (r: number, footprint: Style['footprint']): number | Box =>
  footprint === 'circle' ? r : [-r, -r, r, r]
