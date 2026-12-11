/**
 * The shapes a focused area is drawn with: its outline read from a GeoJSON answer, the world outside
 * it, and each acquisition year's colour as the tiles are painted. No DOM and no network.
 */
import type { Feature, FeatureCollection, Polygon, Position } from 'geojson'

import { YEAR_STOPS } from '@/lib/lidar/bcLidarIndex'
import type { AreaShape } from '@/lib/lidar/lidarBcArea'

/** A year's colour as `yearColorExpression` draws it: linear between the stops, held past the ends. */
export function yearColour(year: number): string {
  const stops = YEAR_STOPS
  if (year <= stops[0][0]) return stops[0][1]
  for (let i = 1; i < stops.length; i++) {
    const [y1, c1] = stops[i]
    if (year > y1) continue
    const [y0, c0] = stops[i - 1]
    const t = (year - y0) / (y1 - y0)
    const channel = (c: string, at: number) => parseInt(c.slice(at, at + 2), 16)
    return `#${[1, 3, 5]
      .map((at) =>
        Math.round(channel(c0, at) + (channel(c1, at) - channel(c0, at)) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')}`
  }
  return stops[stops.length - 1][1]
}

/** The whole world less the area's outer rings: what is dimmed round a focused area. */
export function outsideMask(shape: AreaShape): Feature<Polygon> {
  const outers: Position[][] = shape.type === 'Polygon' ? [shape.coordinates[0]] : shape.coordinates.map((p) => p[0])
  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [-180, -85],
          [180, -85],
          [180, 85],
          [-180, 85],
          [-180, -85],
        ],
        ...outers,
      ],
    },
  }
}

/** Every polygon of a GeoJSON answer as one shape, or null when it holds none. */
export function outlineShape(collection: FeatureCollection): AreaShape | null {
  const polygons: Position[][][] = []
  for (const feature of collection.features ?? []) {
    const g = feature.geometry
    if (g?.type === 'Polygon') polygons.push(g.coordinates)
    else if (g?.type === 'MultiPolygon') polygons.push(...g.coordinates)
  }
  if (polygons.length === 0) return null
  return polygons.length === 1
    ? { type: 'Polygon', coordinates: polygons[0] }
    : { type: 'MultiPolygon', coordinates: polygons }
}
