/** BC Albers ↔ WGS84 for map display and DEM lookups. */
import type { BBox, MultiPolygonCoords } from './types'

import { albersToLngLat } from '@/lib/geo/bcAlbers'

/** One BC Albers definition, shared (`src/lib/geo/bcAlbers.ts`). */
export { lngLatToAlbers, albersToLngLat } from '@/lib/geo/bcAlbers'

export function multiPolygonToLngLat(geometry: MultiPolygonCoords): GeoJSON.MultiPolygon {
  return {
    type: 'MultiPolygon',
    coordinates: geometry.map((polygon) =>
      polygon.map((ring) =>
        ring.map(([x, y]) => {
          const [lng, lat] = albersToLngLat(x, y)
          return [Math.round(lng * 1e7) / 1e7, Math.round(lat * 1e7) / 1e7]
        }),
      ),
    ),
  }
}

/** `[minLng, minLat, maxLng, maxLat]` around an Albers box, from its corners and edge midpoints. */
export function albersBoxToLngLat([minX, minY, maxX, maxY]: BBox): [number, number, number, number] {
  const points = [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
    [(minX + maxX) / 2, minY],
    [(minX + maxX) / 2, maxY],
    [minX, (minY + maxY) / 2],
    [maxX, (minY + maxY) / 2],
  ].map(([x, y]) => albersToLngLat(x, y))
  return [
    Math.min(...points.map((point) => point[0])),
    Math.min(...points.map((point) => point[1])),
    Math.max(...points.map((point) => point[0])),
    Math.max(...points.map((point) => point[1])),
  ]
}
