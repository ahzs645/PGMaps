import { fetchJson } from '@/lib/fetchJson'
import { forecastUrls, parseForecastProduct, readForecastMap, type ForecastProduct } from './forecast'

export function fetchForecastMap(signal?: AbortSignal) {
  return readForecastMap((url) => fetchJson(url, signal))
}

/** One region's forecast product (`GET /forecasts/{lang}/products/{id}`). */
export async function fetchForecastProduct(productId: string, signal?: AbortSignal): Promise<ForecastProduct | null> {
  const payload = await fetchJson<unknown>(forecastUrls.product(productId), signal)
  return parseForecastProduct(payload)
}

/** The forecast covering a point (`GET /forecasts/{lang}/products/point`); null outside every forecast area. */
export async function fetchPointForecast(
  lng: number,
  lat: number,
  signal?: AbortSignal,
): Promise<ForecastProduct | null> {
  const payload = await fetchJson<unknown>(forecastUrls.point(lng, lat), signal)
  return parseForecastProduct(payload)
}
