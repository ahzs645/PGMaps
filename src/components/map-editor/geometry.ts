import { point } from '@turf/helpers'
import kinks from '@turf/kinks'
import contains from '@turf/boolean-point-in-polygon'
import type { EditorArea, LngLat, Item } from './document'

export function centerOf(item: Item): LngLat {
  if ('lngLat' in item) return item.lngLat
  if ('holes' in item && ['circle', 'ellipse'].includes(item.type)) return item.points[0]
  const bounds = extent(item.points)
  return [(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2]
}
export function extent(points: LngLat[]): [LngLat, LngLat] {
  const box: [LngLat, LngLat] = [
    [180, 90],
    [-180, -90],
  ]
  for (const [x, y] of points) {
    box[0][0] = Math.min(box[0][0], x)
    box[0][1] = Math.min(box[0][1], y)
    box[1][0] = Math.max(box[1][0], x)
    box[1][1] = Math.max(box[1][1], y)
  }
  return box
}
export function inBox([x, y]: LngLat, box?: [LngLat, LngLat]) {
  return !box || (x >= box[0][0] && x <= box[1][0] && y >= box[0][1] && y <= box[1][1])
}
export function validShape(a: Pick<EditorArea, 'type' | 'points' | 'holes'>) {
  const [p, q] = a.points
  if (!p || !q) return false
  if (!a.type.startsWith('polygon'))
    return a.type === 'circle' ? p[0] !== q[0] || p[1] !== q[1] : p[0] !== q[0] && p[1] !== q[1]
  if (a.type === 'polygon-hole' && !a.holes.length) return false
  const close = (points: LngLat[]) => [...points, points[0]]
  const rings = [a.points, ...a.holes]
  if (rings.some((r) => r.length < 3)) return false
  const polygon = (coordinates: LngLat[][]): GeoJSON.Feature<GeoJSON.Polygon> => ({
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates },
    properties: {},
  })
  const outer = polygon([close(a.points)])
  return (
    !kinks(polygon(rings.map(close))).features.length && a.holes.every((r) => r.every((p) => contains(point(p), outer)))
  )
}

export function areaOutline(a: Pick<EditorArea, 'type' | 'points'>): LngLat[] {
  const [p, q] = a.points
  if (!q || a.type.startsWith('polygon')) return a.points
  const [x, y] = p
  const cos = Math.max(0.01, Math.cos((y * Math.PI) / 180))
  const dx = (q[0] - x) * cos,
    dy = q[1] - y
  if (a.type === 'rectangle' || a.type === 'square') {
    const h = a.type === 'rectangle' ? dy : Math.sign(dy) * Math.abs(dx)
    return [p, [q[0], y], [q[0], y + h], [x, y + h]]
  }
  const radius = Math.hypot(dx, dy)
  return Array.from({ length: 80 }, (_, i) => {
    const t = (i * Math.PI) / 40
    return [
      x + (Math.cos(t) * (a.type === 'circle' ? radius : dx)) / cos,
      y + Math.sin(t) * (a.type === 'circle' ? radius : dy),
    ]
  })
}
