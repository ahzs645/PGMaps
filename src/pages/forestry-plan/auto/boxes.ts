/** Reading helpers the block's own readers share: a box round some shapes, and fields taken as found. */
import type { RawFeature } from '@/lib/forestry/wfsReads'
import type { Shape } from '@/lib/geo/albersOverlay'

export const isShape = (g: RawFeature['geometry']): g is Shape => g?.type === 'Polygon' || g?.type === 'MultiPolygon'
export const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)
export const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)

/** A box round some shapes, grown by some metres: west, south, east, north. */
export function boxOf(shapes: readonly Shape[], metres: number): [number, number, number, number] {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const shape of shapes)
    for (const rings of shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates)
      for (const [lng, lat] of rings[0]) {
        west = Math.min(west, lng)
        east = Math.max(east, lng)
        south = Math.min(south, lat)
        north = Math.max(north, lat)
      }
  const dy = metres / 111_000
  const dx = dy / Math.cos((north * Math.PI) / 180)
  return [west - dx, south - dy, east + dx, north + dy]
}
/** The same as DataBC's filter takes it. */
export const boxFilter = (field: string, shapes: readonly Shape[], metres: number) =>
  `BBOX(${field},${boxOf(shapes, metres)
    .map((n) => n.toFixed(5))
    .join(',')},'EPSG:4326')`
/** The same as a ring, from the south-west corner round to the north-east and back, for an exact filter. */
export function boxRing(shapes: readonly Shape[], metres: number): GeoJSON.Position[] {
  const [west, south, east, north] = boxOf(shapes, metres)
  return [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
    [west, south],
  ]
}
