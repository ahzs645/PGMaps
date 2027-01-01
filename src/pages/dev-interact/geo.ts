import area from '@turf/area'
import bbox from '@turf/bbox'
import { closeRing, lineLengthKm } from '@pgmaps/geo-toolkit/calculations'
import { neighbourhoodFeatures, parkFeatures, routeFeatures } from './data'
import type { InteractFeature, InteractFeatureProperties, LayerId, YearRange } from './types'
import { formatNumber, formatSquareKm } from '@/lib/format'

export { circleMeasurementStats, closeRing, lineLengthKm, measurementCanClose } from '@pgmaps/geo-toolkit/calculations'

export function formatArea(squareMeters: number): string {
  const squareKm = squareMeters / 1_000_000
  if (squareKm >= 1) return formatSquareKm(squareKm, { digits: 2 })
  return `${formatNumber(squareMeters / 10_000, { maximumFractionDigits: 1 })} ha`
}

export function formatDistance(km: number): string {
  if (km >= 1) return `${formatNumber(km, { maximumFractionDigits: 2 })} km`
  return `${formatNumber(Math.round(km * 1000))} m`
}

export function layerLabel(layer: LayerId): string {
  if (layer === 'parks') return 'Parks'
  if (layer === 'routes') return 'Transit routes'
  return 'Neighbourhood areas'
}

export function filterCollection<TGeometry extends GeoJSON.Geometry>(
  collection: GeoJSON.FeatureCollection<TGeometry, InteractFeatureProperties>,
  hiddenIds: Set<string>,
  isolatedId: string | null,
  yearRange?: YearRange,
): GeoJSON.FeatureCollection<TGeometry, InteractFeatureProperties> {
  return {
    ...collection,
    features: collection.features.filter((feature) => {
      if (hiddenIds.has(feature.properties.id)) return false
      if (isolatedId && feature.properties.id !== isolatedId) return false
      if (yearRange && !featureMatchesYearRange(feature, yearRange)) return false
      return true
    }),
  }
}

export function featureMatchesYearRange(
  feature: GeoJSON.Feature<GeoJSON.Geometry, InteractFeatureProperties>,
  yearRange: YearRange,
): boolean {
  return feature.properties.issuedYear >= yearRange[0] && feature.properties.issuedYear <= yearRange[1]
}

export function featureBounds(feature: InteractFeature): [number, number, number, number] {
  return bbox(feature) as [number, number, number, number]
}

export function relatedFeaturesAtPoint(
  point: [number, number],
  primary: InteractFeature,
  includeFeature: (feature: InteractFeature) => boolean = () => true,
): InteractFeature[] {
  const seen = new Set<string>([primary.properties.id])
  const related: InteractFeature[] = [primary]

  for (const feature of [...neighbourhoodFeatures.features, ...parkFeatures.features, ...routeFeatures.features]) {
    if (seen.has(feature.properties.id)) continue
    if (!includeFeature(feature)) continue
    if (boundsContainPoint(featureBounds(feature), point)) {
      related.push(feature)
      seen.add(feature.properties.id)
    }
  }

  return related
}

export function measurementStats(points: [number, number][], complete: boolean) {
  if (points.length < 2) return null
  const lineCoordinates = complete ? closeRing(points) : points
  const perimeter = lineLengthKm(lineCoordinates)
  const areaValue =
    points.length >= 3
      ? area({
          type: 'Feature',
          properties: {},
          geometry: { type: 'Polygon', coordinates: [closeRing(points)] },
        })
      : 0
  return { perimeter, area: areaValue }
}

function boundsContainPoint(bounds: [number, number, number, number], point: [number, number]): boolean {
  return point[0] >= bounds[0] && point[0] <= bounds[2] && point[1] >= bounds[1] && point[1] <= bounds[3]
}
