import { getReturnPeriodScore } from '@/lib/mapApps/floodLegend'
/**
 * The BC River Forecast Centre's stations for the flood tab, kept free of React and the DOM so the
 * tab's read atom (`state/flood.ts`) can call it. It reads the network only through the `fetch` it
 * is given.
 */
import { DEFAULT_LOCALE } from '@/lib/format'
// The browser provides Fetch, Field provides its host-aware, cancellable reader.
type FetchFn = (
  url: string,
  init: { signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>

export type FloodPointMode = 'current' | 'clever' | 'coffee'
export type FloodRiskFilter = 'all' | '2y' | '5y'

export const FLOOD_MODE_OPTIONS: Array<{ value: FloodPointMode; label: string }> = [
  { value: 'current', label: 'Current return periods' },
  { value: 'clever', label: 'CLEVER forecast' },
  { value: 'coffee', label: 'COFFEE forecast' },
]

export const FLOOD_RISK_OPTIONS: Array<{ value: FloodRiskFilter; label: string }> = [
  { value: 'all', label: 'All stations' },
  { value: '2y', label: '2-year or higher' },
  { value: '5y', label: '5-year or higher' },
]

export function meetsFloodRisk(score: number, riskFilter: FloodRiskFilter): boolean {
  if (riskFilter === 'all') return true
  if (riskFilter === '2y') return score >= 2
  return score >= 5
}

const basinFillColor: ['interpolate', ['linear'], ['coalesce', ['get', string], number], ...(number | string)[]] = [
  'interpolate',
  ['linear'],
  ['coalesce', ['get', 'basinID'], 0],
  1,
  '#38bdf8',
  8,
  '#22c55e',
  15,
  '#f59e0b',
  22,
  '#a78bfa',
  26,
  '#64748b',
]
export const FLOOD_BASIN_PAINT = {
  fill: { 'fill-color': basinFillColor, 'fill-opacity': 0.14 },
  line: { 'line-color': basinFillColor, 'line-opacity': 0.6, 'line-width': 0.8 },
}
export const floodModeLabel = (mode: FloodPointMode) => FLOOD_MODE_OPTIONS.find((o) => o.value === mode)!.label

interface ArcGisFeature<T> {
  attributes?: T
  geometry?: {
    x?: number
    y?: number
  }
}

interface ArcGisResponse<T> {
  features?: Array<ArcGisFeature<T>>
  error?: {
    message?: string
  }
}

export interface CurrentStationAttributes {
  Station_ID?: string
  Station_Name?: string
  LATITUDE?: number
  LONGITUDE?: number
  Current_Reading_?: string
  Return_Period?: string
  PCT_of_Mean_Ann_Disch_?: string
  WSC_Real_Time_Data?: string
  Updated_at?: number
}

interface ForecastStationAttributes {
  Station_ID?: string
  Basin?: string
  Station_Name?: string
  LATITUDE?: number
  LONGITUDE?: number
  Latest_Reading?: string
  Return_Period_OBS?: string
  Forecast_maximum_in_5_days?: string
  Return_Period_FOR?: string
  Forecast_average_in_5_days?: string
  ReturnPeriodAve?: string
  Forecast_minimum_in_5_days?: string
  ReturnPeriodMin?: string
  Hydrograph_url?: string
  Issued_at?: string
}

export interface FloodStationProperties {
  id: string
  name: string
  mode: FloodPointMode
  basin: string
  reading: string
  observedReturnPeriod: string
  forecastReturnPeriod: string
  forecastMaximum: string
  hydrographUrl: string
  sourceUrl: string
  updatedAt: string
  riskScore: number
}

/**
 * A station's figures under the names both clients print. The current gauges have no forecast: their
 * service gives one return period and the flow as a percent of mean annual discharge, which
 * `forecastMaximum` carries.
 */
export function floodFigures(p: FloodStationProperties): { label: string; value: string }[] {
  return p.mode === 'current'
    ? [
        { label: 'Return period', value: p.observedReturnPeriod },
        { label: 'Percent of mean annual discharge', value: p.forecastMaximum },
      ]
    : [
        { label: 'Observed return period', value: p.observedReturnPeriod },
        { label: 'Forecast return period', value: p.forecastReturnPeriod },
        { label: 'Five-day maximum', value: p.forecastMaximum },
      ]
}

export type FloodStationFeature = GeoJSON.Feature<GeoJSON.Point, FloodStationProperties>
export type FloodStationCollection = GeoJSON.FeatureCollection<GeoJSON.Point, FloodStationProperties>
export type FloodBasinCollection = GeoJSON.FeatureCollection<
  GeoJSON.Polygon | GeoJSON.MultiPolygon,
  Record<string, unknown>
>

/** The RFC layers' feature services under `root` (`BC_RFC_ARCGIS_ROOT`). */
export const floodEndpoints = (root: string): Record<FloodPointMode, string> => ({
  current: `${root}/StationInformation/FeatureServer/0/query?where=1%3D1&outFields=*&returnGeometry=true&f=json&resultRecordCount=2000`,
  clever: `${root}/CLM_MapHub_forecast/FeatureServer/0/query?where=1%3D1&outFields=*&returnGeometry=true&f=json&resultRecordCount=2000`,
  coffee: `${root}/coffee_MapHub_forecast/FeatureServer/0/query?where=1%3D1&outFields=*&returnGeometry=true&f=json&resultRecordCount=2000`,
})

function cleanText(value: unknown, fallback = 'Not reported'): string {
  if (typeof value !== 'string') return fallback
  return value.replace(/^=/, '').trim() || fallback
}

export { getReturnPeriodScore }

function formatArcGisDate(value: number | undefined): string {
  if (!value) return 'Unknown'
  return new Date(value).toLocaleString(DEFAULT_LOCALE, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

async function fetchArcGis<T>(fetch: FetchFn, url: string, signal?: AbortSignal): Promise<ArcGisResponse<T>> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`BC RFC request failed: ${response.status}`)
  const json = (await response.json()) as ArcGisResponse<T>
  if (json.error?.message) throw new Error(json.error.message)
  return json
}

function stationGeometry<T extends { LATITUDE?: number; LONGITUDE?: number }>(
  feature: ArcGisFeature<T>,
): [number, number] | null {
  const attrLon = feature.attributes?.LONGITUDE
  const attrLat = feature.attributes?.LATITUDE
  if (
    typeof attrLon === 'number' &&
    typeof attrLat === 'number' &&
    Number.isFinite(attrLon) &&
    Number.isFinite(attrLat) &&
    Math.abs(attrLon) <= 180 &&
    Math.abs(attrLat) <= 90
  ) {
    return [attrLon, attrLat]
  }

  const lon = feature.geometry?.x
  const lat = feature.geometry?.y
  if (typeof lon !== 'number' || typeof lat !== 'number') return null
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null
  if (Math.abs(lon) > 180 || Math.abs(lat) > 90) return null
  return [lon, lat]
}

export function normalizeCurrentStation(feature: ArcGisFeature<CurrentStationAttributes>): FloodStationFeature | null {
  const coordinates = stationGeometry(feature)
  const attributes = feature.attributes
  if (!coordinates || !attributes?.Station_ID) return null
  const observedReturnPeriod = cleanText(attributes.Return_Period, 'N/A')
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates },
    properties: {
      id: attributes.Station_ID,
      name: cleanText(attributes.Station_Name, attributes.Station_ID),
      mode: 'current',
      basin: 'Current WSC station',
      reading: cleanText(attributes.Current_Reading_),
      observedReturnPeriod,
      forecastReturnPeriod: observedReturnPeriod,
      forecastMaximum: cleanText(attributes.PCT_of_Mean_Ann_Disch_),
      hydrographUrl: '',
      sourceUrl: attributes.WSC_Real_Time_Data ?? '',
      updatedAt: formatArcGisDate(attributes.Updated_at),
      riskScore: getReturnPeriodScore(observedReturnPeriod),
    },
  }
}

export function normalizeForecastStation(
  mode: 'clever' | 'coffee',
  feature: ArcGisFeature<ForecastStationAttributes>,
): FloodStationFeature | null {
  const coordinates = stationGeometry(feature)
  const attributes = feature.attributes
  if (!coordinates || !attributes?.Station_ID) return null
  const forecastReturnPeriod = cleanText(attributes.Return_Period_FOR, 'N/A')
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates },
    properties: {
      id: `${mode}-${attributes.Station_ID}`,
      name: cleanText(attributes.Station_Name, attributes.Station_ID),
      mode,
      basin: cleanText(attributes.Basin, 'Unassigned basin'),
      reading: cleanText(attributes.Latest_Reading),
      observedReturnPeriod: cleanText(attributes.Return_Period_OBS, 'N/A'),
      forecastReturnPeriod,
      forecastMaximum: cleanText(attributes.Forecast_maximum_in_5_days),
      hydrographUrl: attributes.Hydrograph_url ?? '',
      sourceUrl: '',
      updatedAt: cleanText(attributes.Issued_at, 'Unknown'),
      riskScore: getReturnPeriodScore(forecastReturnPeriod),
    },
  }
}

/** The stations of one RFC layer, read from its ArcGIS feature service. */
export async function readFloodStations(
  fetch: FetchFn,
  mode: FloodPointMode,
  root: string,
  signal?: AbortSignal,
): Promise<FloodStationFeature[]> {
  const endpoints = floodEndpoints(root)
  const response =
    mode === 'current'
      ? await fetchArcGis<CurrentStationAttributes>(fetch, endpoints.current, signal)
      : await fetchArcGis<ForecastStationAttributes>(fetch, endpoints[mode], signal)
  return (response.features ?? [])
    .map((feature) =>
      mode === 'current'
        ? normalizeCurrentStation(feature as ArcGisFeature<CurrentStationAttributes>)
        : normalizeForecastStation(mode, feature as ArcGisFeature<ForecastStationAttributes>),
    )
    .filter((feature): feature is FloodStationFeature => Boolean(feature))
}
