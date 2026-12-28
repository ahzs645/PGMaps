export type FalloutProperties = {
  id: string
  name: string
  description: string
  rawDescription: string
  province: string
  sourceStyle: string
  sourceColor: string | null
  sourceIcon: string
  sourceWidth: number | null
  featureType: string
}

export type FalloutPointFeature = GeoJSON.Feature<GeoJSON.Point, FalloutProperties>
export type FalloutLineFeature = GeoJSON.Feature<GeoJSON.LineString, FalloutProperties>
export type FalloutFeature = FalloutPointFeature | FalloutLineFeature
export type FalloutCollection = GeoJSON.FeatureCollection<GeoJSON.Point | GeoJSON.LineString, FalloutProperties> & {
  metadata?: {
    title?: string
    totalFeatures?: number
    byGeometry?: Record<string, number>
    byProvince?: Record<string, number>
    byType?: Record<string, number>
  }
}

export const FALLOUT_URL = '/data/fallout/fallout-reporting-posts-canada.geojson'
export const CANADA_CENTER: [number, number] = [-96.8, 56.1]
export const POINT_COLOR = '#dc2626'
export const LINE_COLOR = '#f59e0b'

export function falloutChoices(features: FalloutCollection['features'], key: 'province' | 'featureType') {
  return [...new Set(features.map(({ properties }) => properties[key]))].sort((a, b) => a.localeCompare(b))
}

export function filterFallout(
  features: FalloutCollection['features'],
  province: string,
  featureType: string,
  query: string,
) {
  const term = query.trim().toLowerCase()
  return features.filter(({ properties }) => {
    if (province !== 'All' && properties.province !== province) return false
    if (featureType !== 'All' && properties.featureType !== featureType) return false
    return (
      !term ||
      `${properties.name} ${properties.description} ${properties.province} ${properties.featureType}`
        .toLowerCase()
        .includes(term)
    )
  })
}
