/**
 * The BC River Forecast Centre's stations for the flood tab, kept free of React and the DOM so the
 * tab's read atom (`state/flood.ts`) can call it. It reads the network only through the `fetch` it
 * is given.
 */
import { DEFAULT_LOCALE } from '@/lib/format'
import type { FetchFn } from '@/lib/state/services'

export type FloodPointMode = 'current' | 'clever' | 'coffee'
export type FloodRiskFilter = 'all' | '2y' | '5y'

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

interface CurrentStationAttributes {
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

export function getReturnPeriodScore(value: string): number {
  const normalized = value.replace(/^=/, '').trim().toLowerCase()
  if (!normalized || normalized.includes('n/a') || normalized.includes('no data') || normalized.includes('no rtp'))
    return -1
  if (normalized.includes('<1')) return 0
  const rangeMatch = normalized.match(/(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)\s*y?/)
  if (rangeMatch) return Number(rangeMatch[1])
  const singleMatch = normalized.match(/(\d+(?:\.\d+)?)\s*y/)
  return singleMatch ? Number(singleMatch[1]) : 0
}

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
