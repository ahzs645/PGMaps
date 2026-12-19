import { fetchJson } from '@/lib/fetchJson'
import {
  AVALANCHE_CANADA_API,
  FORECAST_LANGUAGE,
  parseForecastAreas,
  parseForecastMetadata,
  parseForecastProduct,
  type ForecastArea,
  type ForecastProduct,
  type ForecastRegion,
} from './forecast'

const base = `${AVALANCHE_CANADA_API}/forecasts/${FORECAST_LANGUAGE}`

/** Avalanche Canada's current forecast areas as polygons (`GET /forecasts/{lang}/areas`). */
export async function fetchForecastAreas(signal?: AbortSignal): Promise<ForecastArea[]> {
  return parseForecastAreas(await fetchJson<unknown>(`${base}/areas`, signal))
}

/** Each area's danger rating and product id (`GET /forecasts/{lang}/metadata`), keyed by area id. */
export async function fetchForecastRegions(signal?: AbortSignal): Promise<Map<string, ForecastRegion>> {
  return parseForecastMetadata(await fetchJson<unknown>(`${base}/metadata`, signal))
}

/** One region's forecast product (`GET /forecasts/{lang}/products/{id}`). */
export async function fetchForecastProduct(productId: string, signal?: AbortSignal): Promise<ForecastProduct | null> {
  const payload = await fetchJson<unknown>(`${base}/products/${encodeURIComponent(productId)}`, signal)
  return parseForecastProduct(payload)
}

/** The forecast covering a point (`GET /forecasts/{lang}/products/point`); null outside every forecast area. */
export async function fetchPointForecast(
  lng: number,
  lat: number,
  signal?: AbortSignal,
): Promise<ForecastProduct | null> {
  const query = new URLSearchParams({ lat: String(lat), long: String(lng) })
  const payload = await fetchJson<unknown>(`${base}/products/point?${query.toString()}`, signal)
  return parseForecastProduct(payload)
}
