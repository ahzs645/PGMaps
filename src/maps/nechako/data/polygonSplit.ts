import { splitSurface } from '@pgmaps/geo-toolkit/editing'
import type { Feature, FeatureCollection, LineString, MultiLineString, MultiPolygon, Polygon } from 'geojson'

export function splitPolygon(
  source: Feature<Polygon | MultiPolygon>,
  cutter: Feature<LineString | MultiLineString>,
): FeatureCollection {
  const pieces = splitSurface(source.geometry, [cutter.geometry])
  return {
    type: 'FeatureCollection',
    features: pieces.map((geometry, index) => ({
      type: 'Feature',
      properties: { ...source.properties, operation: 'split-polygon', part: index + 1 },
      geometry,
    })),
  }
}
