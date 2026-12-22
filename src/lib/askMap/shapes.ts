import { cumulativeMetres } from '@/lib/routeTools/geometry'
import type { Box, Position } from './types'

/** The outer rings of an area. */
function outerRings(geometry: GeoJSON.Geometry): Position[][] {
  if (geometry.type === 'Polygon') return [geometry.coordinates[0] as Position[]]
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.map((polygon) => polygon[0] as Position[])
  return []
}

/** A point well inside an area's largest part: the middle of its widest east-west chord, near its middle latitudes. */
export function insidePoint(geometry: GeoJSON.Geometry): Position | null {
  const rings = outerRings(geometry).filter((ring) => ring?.length > 3)
  if (!rings.length) return null
  const lengths = rings.map((ring) => cumulativeMetres(ring)[ring.length - 1])
  const ring = rings[lengths.indexOf(Math.max(...lengths))]
  const lats = ring.map(([, lat]) => lat)
  const [south, north] = [Math.min(...lats), Math.max(...lats)]
  let best: { point: Position; score: number } | null = null
  for (let i = 1; i < 12; i++) {
    const share = i / 12
    const lat = south + (north - south) * share
    const crossings: number[] = []
    for (let j = 1; j < ring.length; j++) {
      const [a, b] = [ring[j - 1], ring[j]]
      if (a[1] > lat !== b[1] > lat) crossings.push(a[0] + ((lat - a[1]) / (b[1] - a[1])) * (b[0] - a[0]))
    }
    crossings.sort((a, b) => a - b)
    for (let j = 1; j < crossings.length; j += 2) {
      // A wide chord at the very top or bottom of a shape makes a poor place for its badge.
      const score = (crossings[j] - crossings[j - 1]) * (1 - Math.abs(share - 0.5))
      if (!best || score > best.score) best = { point: [(crossings[j] + crossings[j - 1]) / 2, lat], score }
    }
  }
  return best?.point ?? ring[0]
}

/** One area from several polygons, as a park filed in parts. */
export function mergeAreas(geometries: readonly GeoJSON.Geometry[]): GeoJSON.Geometry {
  const polygons = geometries.flatMap((geometry) =>
    geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [],
  )
  return polygons.length === 1
    ? { type: 'Polygon', coordinates: polygons[0] }
    : { type: 'MultiPolygon', coordinates: polygons }
}

/** A box round a position, `km` to each side. */
export function boxAround([lng, lat]: Position, km: number): Box {
  const [dy, dx] = [km / 111.2, km / (111.2 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)))]
  return [lng - dx, lat - dy, lng + dx, lat + dy]
}
