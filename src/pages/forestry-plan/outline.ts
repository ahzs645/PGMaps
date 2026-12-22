import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { Shape } from '../block-planning/plan'

export const ringsOf = (g: Shape) => (g.type === 'Polygon' ? g.coordinates : g.coordinates.flat())

/** An outline in BC Albers metres, north up, with cut-outs and separate parts kept. */
export const pathOf = (g: Shape) =>
  ringsOf(g)
    .map(
      (ring) =>
        'M' +
        ring
          .map(([lng, lat]) => {
            const [x, y] = lngLatToAlbers(lng, lat)
            return `${x.toFixed(0)},${(-y).toFixed(0)}`
          })
          .join('L') +
        'Z',
    )
    .join('')

/** A 2:1 view centred on an outline, as many times its size as `room`. */
export function viewOf(g: Shape, room: number) {
  const points = ringsOf(g).flatMap((ring) => ring.map(([lng, lat]) => lngLatToAlbers(lng, lat)))
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => -y)
  const side = Math.max(1, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
  const [x, y] = [(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2]
  const [w, h] = [side * 2 * room, side * room]
  return [x - w / 2, y - h / 2, w, h].map(Math.round).join(' ')
}
