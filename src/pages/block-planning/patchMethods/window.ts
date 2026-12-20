import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { BlockShape } from '../plan'

export function studyWindow(shapes: BlockShape[], pad: number): [number, number, number, number] {
  let w = Infinity,
    s = Infinity,
    e = -Infinity,
    n = -Infinity
  for (const { geometry: g } of shapes) {
    for (const p of g.type === 'Polygon' ? [g.coordinates] : g.coordinates)
      for (const [lon, lat] of p[0]) {
        const [x, y] = lngLatToAlbers(lon, lat)
        w = Math.min(x, w)
        e = Math.max(x, e)
        s = Math.min(y, s)
        n = Math.max(y, n)
      }
  }
  return [w - pad, s - pad, e + pad, n + pad]
}
