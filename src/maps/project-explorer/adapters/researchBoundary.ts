import pointOnFeature from '@turf/point-on-feature'

import { researchBoundaryData } from './researchMap'

export function selectResearchBoundary(source: GeoJSON.FeatureCollection, idProperty: string, featureId: string) {
  const data = researchBoundaryData(source, idProperty, featureId)
  const anchor = pointOnFeature(data).geometry.coordinates as [number, number]
  return { data, anchor }
}
