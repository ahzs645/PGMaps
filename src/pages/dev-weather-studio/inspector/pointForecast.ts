import { DEFAULT_LOCALE } from '@/lib/format'
import { forecastHours } from '../forecast/horizons'
import { inDomain, type LiveModel } from '../forecast/request'
import { validPoint, type WeatherPoint } from './locations'
import type { Measure, PointHour, PointSeries } from './measurements'

export type PointModel = LiveModel | 'gfs_seamless' | 'icon_seamless'

// The ERA5 reference and integrated moisture transport are Pacific replay products.
const FIELDS: Record<Exclude<Measure, 'pressureAnomaly' | 'ivt'> | 'direction', readonly [string, string]> = {
  temperature: ['temperature_2m', '°C'],
  apparent: ['apparent_temperature', '°C'],
  humidity: ['relative_humidity_2m', '%'],
  wind: ['wind_speed_10m', 'km/h'],
  direction: ['wind_direction_10m', '°'],
  gust: ['wind_gusts_10m', 'km/h'],
  pressure: ['pressure_msl', 'hPa'],
  precipitation: ['precipitation', 'mm'],
  rain: ['rain', 'mm'],
  snow: ['snowfall', 'cm'],
  cloud: ['cloud_cover', '%'],
  cape: ['cape', 'J/kg'],
  freezing: ['freezing_level_height', 'm'],
}
export const DEFAULT_POINT_HOURS = 120
export type PointDuration = '5d' | '7d' | 'max'

/** A comparison shares one UTC time axis. The longer forecast sets the request
 * length, but each set of readings still ends at its own last available hour. */
export function pointHours(model: PointModel, compare?: PointModel, duration: PointDuration = '5d') {
  if (duration === '5d') return DEFAULT_POINT_HOURS
  const limit = Math.max(forecastHours(model, 'max'), compare ? forecastHours(compare, 'max') : 0)
  return duration === '7d' ? Math.min(limit, 168) : limit
}

/** Open-Meteo can silently drop an out-of-domain regional model from a pair. */
export function pointModelAvailable({ lat, lng }: WeatherPoint, model: PointModel) {
  if (model !== 'gem_hrdps_continental' && model !== 'gem_regional') return true
  return inDomain(model, Number(lng.toFixed(2)), Number(lat.toFixed(2)))
}

/** Send a rounded map location only. Both models in one request share a UTC axis. */
export function pointForecastUrl(
  { lat, lng }: WeatherPoint,
  model: PointModel,
  compare?: PointModel,
  duration?: PointDuration,
) {
  if (!validPoint(lat, lng)) throw Error('Invalid forecast location')
  const params = new URLSearchParams({
    latitude: lat.toFixed(2),
    longitude: lng.toFixed(2),
    hourly: Object.values(FIELDS)
      .map(([id]) => id)
      .join(','),
    models: compare ? [model, compare].join(',') : model,
    timeformat: 'unixtime',
    timezone: 'auto',
    cell_selection: 'nearest',
    forecast_hours: String(pointHours(model, compare, duration)),
    wind_speed_unit: 'kmh',
  })
  return 'https://api.open-meteo.com/v1/forecast?' + params
}

interface ForecastResponse {
  hourly?: Record<string, unknown>
  hourly_units?: Record<string, unknown>
  error?: boolean
  timezone?: string
  utc_offset_seconds?: number
}

/** Use the provider's offset when the browser has stale zone data (e.g. BC in 2026).
 * Otherwise the device's civil time rules account for changes during the forecast. */
function localClock({ timezone, utc_offset_seconds: offset }: ForecastResponse, first: number) {
  if (!timezone || typeof offset !== 'number' || !Number.isFinite(offset) || Math.abs(offset) > 14 * 3600) return
  const settings: Intl.DateTimeFormatOptions = {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }
  try {
    const format = new Intl.DateTimeFormat(DEFAULT_LOCALE, { ...settings, timeZone: timezone })
    const clock = Object.fromEntries(format.formatToParts(first).map(({ type, value }) => [type, value]))
    const expected = new Date(first + offset * 1000)
    if (Number(clock.hour) === expected.getUTCHours() && Number(clock.minute) === expected.getUTCMinutes()) {
      return (time: number) => format.format(time) + ' · ' + timezone
    }
  } catch {
    // A recently introduced time zone may be unknown in this browser.
  }
  const fixed = new Intl.DateTimeFormat(DEFAULT_LOCALE, { ...settings, timeZone: 'UTC' })
  return (time: number) => fixed.format(time + offset * 1000) + ' · UTC' + (offset >= 0 ? '+' : '') + offset / 3600
}

export function readPointForecast(payload: unknown, model: PointModel, compare?: PointModel, duration?: PointDuration) {
  const reply = payload as ForecastResponse | null
  const hourly = reply?.hourly
  const units = reply?.hourly_units
  const times = hourly?.time
  if (
    !reply ||
    reply.error ||
    !hourly ||
    !Array.isArray(times) ||
    !times.length ||
    times.length > pointHours(model, compare, duration) ||
    times.some(
      (time, i) =>
        !Number.isSafeInteger(time) || time <= 0 || time > 8.64e12 || (i > 0 && time - times[i - 1] !== 3600),
    )
  ) {
    throw Error('Invalid hourly forecast')
  }
  const localTime = localClock(reply, times[0] * 1000)
  const series = (id: PointModel): PointSeries => {
    // A single model has unsuffixed keys. A comparison must never read those keys
    // as evidence for either model. Some models omit gusts, CAPE or freezing height.
    const suffix = compare ? '_' + id : ''
    const hours = times.slice(0, forecastHours(id, 'max')).map((time, i) => {
      const hour = { time: time * 1000, pressureAnomaly: NaN, ivt: NaN } as PointHour
      for (const field of Object.keys(FIELDS) as (keyof typeof FIELDS)[]) {
        const [name, unit] = FIELDS[field]
        const values = hourly[name + suffix]
        const value = Array.isArray(values) && units?.[name + suffix] === unit ? values[i] : NaN
        hour[field] = Number.isFinite(value) ? value : NaN
      }
      if (hour.wind === 0 || hour.direction < 0 || hour.direction > 360) hour.direction = NaN
      return hour
    })
    // Regional models can report a tail of null values beyond their horizon.
    while (hours.length && !hasWeather(hours[hours.length - 1])) hours.pop()
    return {
      model: id,
      source: 'Open-Meteo · CC BY 4.0',
      sourceUrl: 'https://open-meteo.com/',
      kind: 'point',
      hours,
      level: 'surface',
      accumulationHours: 1,
      localTime,
    }
  }
  const primary = series(model)
  if (!primary.hours.length) throw Error('No point coverage')
  return { primary, comparison: compare ? series(compare) : undefined }
}

function hasWeather(hour: PointHour) {
  return (Object.keys(FIELDS) as (keyof typeof FIELDS)[]).some(
    (field) => field !== 'direction' && Number.isFinite(hour[field]),
  )
}
