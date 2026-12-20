import type { CurrentStationAttributes } from '@/maps/pgdata/floodData'
import { fromFwa, fromRfc, type Gauge, type Stream } from './hydrology'

export const SOURCE_CREDIT = 'BC Freshwater Atlas via Hillcrest fwapg · WSC via BC River Forecast Centre · OGL-BC'
export const REPORT =
  'https://www.fraserbasin.bc.ca/_Library/TR_Flood/CRD_Flood_Hazard_Assessment_2021_Final_Web.pdf#page=40'
export const RFC = 'https://www.arcgis.com/home/item.html?id=606341c799ca40268dbe7eed39541bb9'
const FWA = 'https://features.hillcrestgeo.ca/fwa'
export const STREAMS = FWA + '/collections/whse_basemapping.fwa_streams'
const STREAM_LIMIT = 2000
export const MIN_ZOOM = 8
export function minOrder(zoom: number) {
  return zoom < 9 ? 6 : zoom < 10 ? 5 : zoom < 11 ? 3 : 1
}

type Region = { west: number; south: number; east: number; north: number }
export function streamUrl(view: { bounds: Region; zoom: number }) {
  const { west, south, east, north } = view.bounds
  // Bound the query even on large displays. At regional scales ask the
  // service for trunk streams first, before applying its feature limit.
  if (view.zoom < MIN_ZOOM || east < -139 || west > -110 || north < 47 || south > 60.01) return null
  const params = new URLSearchParams({
    bbox: [west, south, east, north].map((value) => value.toFixed(6)).join(','),
    properties:
      'linear_feature_id,gnis_name,stream_order,length_metre,gradient,upstream_area_ha,watershed_group_code,blue_line_key,downstream_route_measure',
    precision: '6',
    limit: String(STREAM_LIMIT + 1),
  })
  if (minOrder(view.zoom) > 1) params.set('filter', `stream_order >= ${minOrder(view.zoom)}`)
  return STREAMS + '/items?' + params
}

// At exactly zero some route mouths fail in FWA_WatershedAtMeasure (e.g.
// 356249834). Locate those outlets just inside the selected reach. Retain
// the provider's original measure in the stream attributes and exports.
export function outletMeasure({ downstreamMeasureM, lengthM }: Stream['properties']) {
  if (downstreamMeasureM !== 0 || !lengthM) return downstreamMeasureM
  return Math.min(0.01, lengthM / 2)
}

export function basinUrl(properties: Stream['properties']) {
  const { routeId, upstreamKm2 } = properties
  const measure = outletMeasure(properties)
  if (!routeId || routeId === '0' || measure == null || upstreamKm2 === 0) return null
  const params = new URLSearchParams({
    precision: '6',
    blue_line_key: routeId,
    downstream_route_measure: String(measure),
  })
  return FWA + '/functions/postgisftw.fwa_watershedatmeasure/items?' + params
}

export function parseStreams(json: GeoJSON.FeatureCollection<GeoJSON.LineString, Record<string, unknown>>) {
  if (!Array.isArray(json.features)) throw new Error('Invalid stream response')
  const streams = json.features
    .slice(0, STREAM_LIMIT)
    .map(fromFwa)
    .filter((f): f is Stream => !!f)
  if (!streams.length && json.features.length) throw new Error('Missing stream geometry')
  return {
    streams: streams.sort((a, b) => (a.properties.order ?? 0) - (b.properties.order ?? 0)),
    partial: streams.length < json.features.length,
  }
}
export function parseStations(json: {
  features?: { attributes: CurrentStationAttributes }[]
  exceededTransferLimit?: boolean
}) {
  const gauges = json.features?.map((f) => fromRfc(f.attributes)).filter((f): f is Gauge => !!f)
  if (!gauges?.length) throw new Error('No gauge locations')
  return { gauges, partial: Boolean(json.exceededTransferLimit) || gauges.length !== json.features?.length }
}
export function parseBasin(
  json: GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, { area_ha?: number; refine_method?: string }>,
) {
  if (!Array.isArray(json?.features)) throw new Error('Invalid catchment response')
  const geometry = json.features[0]?.geometry
  if (!geometry) return null
  const shell =
    geometry.type === 'Polygon'
      ? geometry.coordinates?.[0]
      : geometry.type === 'MultiPolygon'
        ? geometry.coordinates?.[0]?.[0]
        : null
  if (!shell || shell.length < 4 || !shell.every((point) => Number.isFinite(point?.[0]) && Number.isFinite(point?.[1])))
    return null
  return json
}

export function intersectsView(stream: Stream, { west, south, east, north }: Region) {
  let left = Infinity,
    right = -Infinity,
    top = -Infinity,
    bottom = Infinity
  for (const [x, y] of stream.geometry.coordinates) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    bottom = Math.min(bottom, y)
    top = Math.max(top, y)
  }
  return left <= east && right >= west && bottom <= north && top >= south
}
