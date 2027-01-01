import { circleCoordinates, closeRing, distanceKm, measurementCanClose } from '@pgmaps/geo-toolkit/calculations'
import { boundsPolygon } from '../study'
import type { DrawTool, LngLat } from '../types'

export type AreaTool = 'circle' | 'rectangle' | 'site'

export function drawsPolygon(tool: DrawTool) {
  return tool === 'site' || tool === 'building'
}

/** Exactly one unambiguous boundary, preserving holes for the host's geometry checks. */
export function importedSite(collection: GeoJSON.FeatureCollection): GeoJSON.Polygon {
  // The studio's own GeoJSON also contains buildings and street bands.
  const tagged = collection.features.filter((feature) => feature.properties?.studioLayer === 'study')
  const features = tagged.length ? tagged : collection.features
  if (features.length === 1) {
    const geometry = features[0].geometry
    if (geometry?.type === 'Polygon') return geometry
    if (geometry?.type === 'MultiPolygon' && geometry.coordinates?.length === 1) {
      return { type: 'Polygon', coordinates: geometry.coordinates[0] }
    }
  }
  throw new Error('Choose a file with a single polygon for the study area.')
}

/** Preserve opposite corners in either drawing direction. */
export function areaRing(tool: AreaTool, points: LngLat[]): LngLat[] {
  if (tool === 'site') return measurementCanClose(points) ? closeRing(points) : []
  if (points.length < 2) return []
  const [first, last] = points
  if (tool === 'circle') return circleCoordinates(first, distanceKm(first, last))
  const west = Math.min(first[0], last[0])
  const south = Math.min(first[1], last[1])
  const east = Math.max(first[0], last[0])
  const north = Math.max(first[1], last[1])
  if (west === east || south === north) return []
  return boundsPolygon([west, south, east, north]).coordinates[0] as LngLat[]
}

export function drawnSite(tool: AreaTool, points: LngLat[]): GeoJSON.Polygon {
  const ring = areaRing(tool, points)
  if (!ring.length) throw new Error('Choose a different point to give the study area a width and height.')
  return { type: 'Polygon', coordinates: [ring] }
}
