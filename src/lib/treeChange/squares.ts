import proj4 from 'proj4'
import type { TreeCity } from './types'

/** The hectare squares as shapes, `id` being each one's place in the lists. */
export function squareShapes({ squares }: Pick<TreeCity, 'squares'>): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  const { zone, west, north, size, column, row, was, is, community } = squares
  const { inverse } = proj4('EPSG:4326', `+proj=utm +zone=${zone} +ellps=GRS80 +units=m`)
  const corner = (x: number, y: number) =>
    inverse([west + x * size, north - y * size]).map((value) => Math.round(value * 1e6) / 1e6)
  return {
    type: 'FeatureCollection',
    features: column.map((x, id) => {
      const y = row[id]
      const start = corner(x, y)
      return {
        type: 'Feature',
        id,
        properties: { id, cover: is[id], change: is[id] - was[id], community: community[id] },
        geometry: {
          type: 'Polygon',
          coordinates: [[start, corner(x, y + 1), corner(x + 1, y + 1), corner(x + 1, y), start]],
        },
      }
    }),
  }
}
