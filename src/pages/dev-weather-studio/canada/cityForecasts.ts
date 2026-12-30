/**
 * Forecast-period subset of PGMaps 125fe8ab, src/lib/weather/cityForecasts.ts.
 * Keep actual station measurements separate from city-centred forecasts.
 */
export const CITY_PAGE_ITEMS = 'https://api.weather.gc.ca/collections/citypageweather-realtime/items'
export const cityForecastsUrl = (bbox: readonly [number, number, number, number], limit: number) =>
  `${CITY_PAGE_ITEMS}?f=json&limit=${limit}&bbox=${bbox.join(',')}`

export interface CityForecast {
  name: string
  longitude: number
  latitude: number
  updated: number
  periods: { name: string; summary: string }[]
}

type Bilingual = { en?: unknown } | null | undefined
const en = (value: unknown): string | null => {
  const text = (value as Bilingual)?.en
  return typeof text === 'string' && text.trim() ? text.trim() : null
}
const at = (value: unknown, ...path: string[]): unknown =>
  path.reduce<unknown>(
    (node, key) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined),
    value,
  )

export interface CityFeature {
  geometry?: { coordinates?: number[] } | null
  properties?: Record<string, unknown> | null
}

export function readCityForecasts(answer: { features?: CityFeature[] }): CityForecast[] {
  const cities: CityForecast[] = []
  for (const feature of answer.features ?? []) {
    const [longitude, latitude] = feature.geometry?.coordinates ?? []
    const properties = feature.properties ?? {}
    const name = en(properties.name)
    if (!name || !Number.isFinite(longitude) || !Number.isFinite(latitude)) continue
    const forecasts = at(properties.forecastGroup, 'forecasts')
    const periods = (Array.isArray(forecasts) ? forecasts : []).flatMap((forecast) => {
      const period = en(at(forecast, 'period', 'textForecastName')) ?? en(at(forecast, 'period', 'value'))
      const summary = en(at(forecast, 'textSummary'))
      return period && summary ? [{ name: period, summary }] : []
    })
    cities.push({
      name,
      longitude,
      latitude,
      periods,
      updated: typeof properties.lastUpdated === 'string' ? Date.parse(properties.lastUpdated) : NaN,
    })
  }
  return cities
}

export const RELAY_CREDIT = 'https://www.arcgis.com/home/item.html?id=d4ed1027104447548e13d8767af2ca1e'
const RELAY =
  'https://services.arcgis.com/wjcPoefzjpzCgffS/arcgis/rest/services/Environment_Canada_Live_Weather_Conditions/FeatureServer/0/query'

export function relayUrl(bbox: readonly number[], limit: number) {
  return (
    RELAY +
    '?where=1%3D1&geometry=' +
    bbox.join(',') +
    '&geometryType=esriGeometryEnvelope&inSR=4326&outSR=4326&outFields=Station_Name,Updated,Forecast' +
    '&resultRecordCount=' +
    limit +
    '&f=geojson'
  )
}

/** Esri Canada republishes ECCC RSS. Its Updated field timestamps the relay record.
 * Read period text only, never inject the feed's HTML or infer a station observation time. */
export function readRelay({ features }: { features: CityFeature[] }): CityForecast[] {
  return features.flatMap(({ properties, geometry }) => {
    const [longitude, latitude] = geometry?.coordinates ?? []
    const { Station_Name: name, Forecast: text, Updated: updated } = properties ?? {}
    if (typeof name !== 'string' || !name.trim() || typeof text !== 'string' || typeof updated !== 'number') return []
    const periods = text.split(/<br\s*\/?>/i).flatMap((part) => {
      const match = /^<b>([^<]+):<\/b>\s*([^<]+)$/i.exec(part.trim())
      return match ? [{ name: match[1].trim(), summary: match[2].trim() }] : []
    })
    return [{ name: name.trim(), longitude, latitude, updated, periods }]
  })
}
