/** Public CRTC snapshot. The archived carrier tiles are separate, development-only data. */
export type NetworkAvailabilityProperties = {
  id?: string | number
  OBJECTID?: string | number
  Year?: string | number
  Speed?: string
  year?: string | number
  technology?: string
  title?: string
  source?: string
  sourceLayer?: string
  category?: string
}

export type NetworkAvailabilityFeature = GeoJSON.Feature<
  GeoJSON.Polygon | GeoJSON.MultiPolygon,
  NetworkAvailabilityProperties
>

export type NetworkAvailabilityFeatureCollection = GeoJSON.FeatureCollection<
  GeoJSON.Polygon | GeoJSON.MultiPolygon,
  NetworkAvailabilityProperties
>

export const NETWORK_AVAILABILITY_MANIFEST_URL = '/data/network-availability/manifest.json'
export const CRTC_WIRELESS_COVERAGE_PATH = 'crtc-wireless-coverage-current.geojson.gz'
export const CRTC_WIRELESS_COVERAGE_GEOJSON_URL = `/data/network-availability/${CRTC_WIRELESS_COVERAGE_PATH}`

export const CRTC_COVERAGE_COLORS = { '5G': '#0f766e', LTE: '#2563eb', other: '#64748b' }
export const CRTC_COVERAGE_PAINT = { fillOpacity: 0.56, lineColor: '#083344', lineOpacity: 0.18, lineWidth: 0.45 }

/** Keep the combined footprint from hiding streets and individual overlays. */
export function combinedCoverageOpacity(carrierCount: number) {
  return carrierCount ? 0.16 : CRTC_COVERAGE_PAINT.fillOpacity
}
export const CRTC_TECHNOLOGIES = ['LTE', '5G'] as const

/** Draw the broad LTE footprint first and assign the same fallback IDs on either map. */
export function prepareWirelessCoverage(
  geojson: NetworkAvailabilityFeatureCollection,
): NetworkAvailabilityFeatureCollection {
  const order: Record<string, number> = { LTE: 0, '5G': 1 }
  return {
    ...geojson,
    features: geojson.features
      .map((feature, index) => ({
        ...feature,
        properties: {
          ...(feature.properties ?? {}),
          id: feature.properties?.id ?? feature.properties?.OBJECTID ?? index,
        },
      }))
      .sort((a, b) => (order[a.properties.technology ?? ''] ?? 2) - (order[b.properties.technology ?? ''] ?? 2)),
  }
}
