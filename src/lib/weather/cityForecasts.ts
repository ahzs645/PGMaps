/**
 * ECCC's city forecasts: the `citypageweather-realtime` collection (api.weather.gc.ca), one feature
 * per forecast location with its current conditions, forecast periods and warnings, in English and
 * French. Western Canada is about 130 locations and 350 KB compressed: read once when the layer is
 * on, and again hourly. Open Government Licence – Canada.
 *
 * DOM-free.
 */

export const CITY_PAGE_ITEMS = 'https://api.weather.gc.ca/collections/citypageweather-realtime/items'
export const CITY_PAGE_CREDIT =
  'Environment and Climate Change Canada, city page weather, Open Government Licence – Canada'
export const FORECASTS_REFRESH_MS = 60 * 60_000

export const cityForecastsUrl = (bbox: readonly [number, number, number, number], limit = 500) =>
  `${CITY_PAGE_ITEMS}?f=json&limit=${limit}&bbox=${bbox.join(',')}`

export interface ForecastPeriod {
  name: string
  summary: string
  /** The short form ("Rain showers or flurries"). */
  brief: string | null
}

export interface CityForecast {
  id: string
  name: string
  region: string | null
  longitude: number
  latitude: number
  /** When ECCC last issued it. */
  updated: string | null
  /** weather.gc.ca's page for the place. */
  url: string | null
  current: {
    condition: string | null
    temperature: number | null
    humidity: number | null
    windSpeed: number | null
    windGust: number | null
    windDirection: string | null
    pressure: number | null
    station: string | null
    time: string | null
  } | null
  periods: ForecastPeriod[]
  warnings: string[]
}

type Bilingual = { en?: unknown } | null | undefined
const en = (value: unknown): string | null => {
  const text = (value as Bilingual)?.en
  return typeof text === 'string' && text.trim() ? text.trim() : null
}
const enNumber = (value: unknown): number | null => {
  const number = (value as Bilingual)?.en
  return typeof number === 'number' && Number.isFinite(number) ? number : null
}
const at = (value: unknown, ...path: string[]): unknown =>
  path.reduce<unknown>(
    (node, key) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined),
    value,
  )

interface CityFeature {
  id?: string | number
  geometry?: { coordinates?: number[] } | null
  properties?: Record<string, unknown> | null
}

function readCurrent(conditions: unknown): CityForecast['current'] {
  if (!conditions || typeof conditions !== 'object') return null
  const current = {
    condition: en(at(conditions, 'condition')),
    temperature: enNumber(at(conditions, 'temperature', 'value')),
    humidity: enNumber(at(conditions, 'relativeHumidity', 'value')),
    windSpeed: enNumber(at(conditions, 'wind', 'speed', 'value')),
    windGust: enNumber(at(conditions, 'wind', 'gust', 'value')),
    windDirection: en(at(conditions, 'wind', 'direction', 'value')),
    pressure: enNumber(at(conditions, 'pressure', 'value')),
    station: en(at(conditions, 'station', 'value')),
    time: en(at(conditions, 'timestamp')),
  }
  return Object.values(current).some((value) => value !== null) ? current : null
}

/** The warnings still in force: a page not reissued for days keeps ones that have expired. */
function readWarnings(warnings: unknown, now: number): string[] {
  const list = Array.isArray(warnings) ? warnings : warnings ? [warnings] : []
  return list.flatMap((warning) => {
    const expires = Date.parse(en(at(warning, 'expiryTime')) ?? '')
    if (Number.isFinite(expires) && expires < now) return []
    const text = en(at(warning, 'description')) ?? en(at(warning, 'type'))
    return text ? [text] : []
  })
}

export function readCityForecasts(answer: { features?: CityFeature[] }, now = Date.now()): CityForecast[] {
  const cities: CityForecast[] = []
  for (const feature of answer.features ?? []) {
    const [longitude, latitude] = feature.geometry?.coordinates ?? []
    const properties = feature.properties ?? {}
    const name = en(properties.name)
    if (!name || !Number.isFinite(longitude) || !Number.isFinite(latitude)) continue
    const forecasts = at(properties.forecastGroup, 'forecasts')
    const periods = (Array.isArray(forecasts) ? forecasts : []).flatMap((forecast): ForecastPeriod[] => {
      const period = en(at(forecast, 'period', 'textForecastName')) ?? en(at(forecast, 'period', 'value'))
      const summary = en(at(forecast, 'textSummary'))
      return period && summary
        ? [{ name: period, summary, brief: en(at(forecast, 'abbreviatedForecast', 'textSummary')) }]
        : []
    })
    cities.push({
      id: String(properties.identifier ?? feature.id ?? name),
      name,
      region: en(properties.region),
      longitude,
      latitude,
      updated: typeof properties.lastUpdated === 'string' ? properties.lastUpdated : null,
      url: en(properties.url),
      current: readCurrent(properties.currentConditions),
      periods,
      warnings: readWarnings(properties.warnings, now),
    })
  }
  return cities.sort((a, b) => a.name.localeCompare(b.name))
}
