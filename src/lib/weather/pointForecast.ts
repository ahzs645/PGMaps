/**
 * A weather chart's data for one map point from Open-Meteo (https://open-meteo.com/en/docs, CC BY 4.0; the owner
 * accepted its non-commercial terms): hourly temperature and feels-like, precipitation, snowfall, wind and gusts and
 * the freezing level for the coming days, from a model the reader picks. Shared by the web weather page and PGMaps
 * Field. Pure: the caller fetches the URL and hands the JSON in.
 *
 * Like `localWeather.ts`, it forecasts a map point rounded to two decimals (about a kilometre): never a GPS fix
 * or a feature's name.
 */
import { apparentTemperature } from './forecastUnits'

export const POINT_FORECAST_CREDIT = {
  label: 'Weather data by Open-Meteo',
  url: 'https://open-meteo.com/',
  licence: 'CC BY 4.0',
  licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
} as const

/** Days the chart covers. */
export const POINT_FORECAST_DAYS = 5

export type PointModelKey =
  | 'best_match'
  | 'gem_seamless'
  | 'gem_hrdps_continental'
  | 'gem_regional'
  | 'gem_global'
  | 'gfs_seamless'
  | 'ecmwf_ifs025'
  | 'icon_seamless'

export interface PointModel {
  key: PointModelKey
  label: string
  description: string
  /** Open-Meteo returns a freezing level for it (checked 19 December 2026: only these three do). */
  freezingLevel: boolean
}

/**
 * The models the chart offers, each one `models=` value Open-Meteo answered with full hourly series for
 * Prince George on 19 December 2026 (`docs/weather-forecast-layers.md`).
 */
export const POINT_MODELS: readonly PointModel[] = [
  {
    key: 'best_match',
    label: 'Best match',
    description: 'Open-Meteo’s blend of the best models for the place.',
    freezingLevel: true,
  },
  {
    key: 'gem_seamless',
    label: 'GEM (ECCC)',
    description: 'ECCC’s HRDPS, RDPS and GDPS joined, finest first.',
    freezingLevel: false,
  },
  {
    key: 'gem_hrdps_continental',
    label: 'HRDPS (ECCC)',
    description: 'ECCC’s 2.5 km model; about 48 hours.',
    freezingLevel: false,
  },
  { key: 'gem_regional', label: 'RDPS (ECCC)', description: 'ECCC’s 10 km regional model.', freezingLevel: false },
  { key: 'gem_global', label: 'GDPS (ECCC)', description: 'ECCC’s 15 km global model.', freezingLevel: false },
  { key: 'gfs_seamless', label: 'GFS (NOAA)', description: 'NOAA’s GFS with HRRR in the US.', freezingLevel: true },
  { key: 'ecmwf_ifs025', label: 'ECMWF IFS', description: 'ECMWF’s global model at 0.25°.', freezingLevel: false },
  { key: 'icon_seamless', label: 'ICON (DWD)', description: 'DWD’s ICON models joined.', freezingLevel: true },
]

/** Open-Meteo's best match: of the models offered, one of the three with a freezing level, chosen for the place. */
export const DEFAULT_POINT_MODEL: PointModelKey = 'best_match'

export function isPointModelKey(value: unknown): value is PointModelKey {
  return POINT_MODELS.some((model) => model.key === value)
}

const HOURLY = [
  'temperature_2m',
  'apparent_temperature',
  'relative_humidity_2m',
  'precipitation',
  'snowfall',
  'wind_speed_10m',
  'wind_gusts_10m',
  'freezing_level_height',
] as const

/** The Open-Meteo request for a map point and model; throws for a point that is not on the globe. */
export function pointForecastUrl(
  [lon, lat]: readonly [number, number],
  model: PointModelKey,
  days = POINT_FORECAST_DAYS,
): string {
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90)
    throw Error('Invalid forecast location.')
  return (
    'https://api.open-meteo.com/v1/forecast?latitude=' +
    lat.toFixed(2) +
    '&longitude=' +
    lon.toFixed(2) +
    '&hourly=' +
    HOURLY.join(',') +
    '&models=' +
    model +
    // Instants, not wall-clock strings: Open-Meteo writes every hour with the one offset in force when it answers,
    // so past a daylight-saving change its strings were an hour out. `current` dates that answer.
    '&wind_speed_unit=kmh&timezone=auto&timeformat=unixtime&current=temperature_2m&forecast_days=' +
    Math.max(1, Math.min(16, Math.round(days)))
  )
}

/** One hour's values; null where the model gave none. Temperatures °C, rain mm, snow cm, wind km/h, heights m. */
export interface PointForecastHour {
  /** Local time at the point, `YYYY-MM-DDTHH:mm`. */
  time: string
  /** The same instant in milliseconds since the epoch, for a chart's axis. */
  at: number
  temperature: number | null
  /** Open-Meteo's apparent temperature, or ECCC's wind chill or humidex (`apparentTemperature`) where it gave none. */
  feelsLike: number | null
  precipitation: number | null
  snowfall: number | null
  wind: number | null
  gusts: number | null
  freezingLevel: number | null
}

export interface PointForecast {
  model: PointModelKey
  /** The point as asked for, rounded as sent. */
  latitude: number
  longitude: number
  /** The point's time zone as Open-Meteo names it, with its offset: `America/Vancouver (GMT-8)`. */
  timezone: string
  /** Metres above sea level of the model's grid cell. */
  elevation: number | null
  hours: PointForecastHour[]
  /** Whether any hour has a freezing level: false for a model that has none. */
  hasFreezingLevel: boolean
}

export const POINT_FORECAST_UNAVAILABLE = 'The forecast for this point could not be read.'

export const numberAt = (values: unknown, index: number): number | null => {
  if (!Array.isArray(values)) return null
  const value: unknown = values[index]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

const zoneName = (zone: unknown, abbreviation: unknown) => {
  const name = typeof zone === 'string' && zone ? zone : null
  const short = typeof abbreviation === 'string' && abbreviation ? abbreviation : null
  return name && short && name !== short ? `${name} (${short})` : (name ?? short ?? 'local')
}

/**
 * Milliseconds a time zone is ahead of UTC at an instant, from this device's time zone data; null where it has no
 * such zone. One formatter per answer.
 */
function zoneOffsets(zone: unknown): ((at: number) => number | null) | null {
  if (typeof zone !== 'string' || !zone) return null
  let format: Intl.DateTimeFormat
  try {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
    })
  } catch {
    return null
  }
  return (at) => {
    try {
      const part = Object.fromEntries(format.formatToParts(at).map((p) => [p.type, Number(p.value)]))
      const wall = Date.UTC(part.year, part.month - 1, part.day, part.hour % 24, part.minute)
      const offset = wall - Math.floor(at / 60_000) * 60_000
      return Number.isFinite(offset) ? offset : null
    } catch {
      return null
    }
  }
}

/** `YYYY-MM-DDTHH:mm` of a wall-clock instant written as if UTC. */
const wallClock = (ms: number) => new Date(ms).toISOString().slice(0, 16)

/**
 * Each hour's instant and its local wall clock. Instants (`timeformat=unixtime`) are exact; each is labelled with
 * Open-Meteo's offset, moved by any change this device's time zone data puts between the answer (`current.time`)
 * and the hour. Open-Meteo's offset leads because its time zone data can be newer than the device's (it put
 * British Columbia at GMT-7 in December 2026); the device's only adds the changes. Strings (an answer without
 * `timeformat`) are Open-Meteo's own one-offset labels, kept as they were.
 */
export function hourTimes(record: Record<string, unknown>, times: unknown[]): ({ time: string; at: number } | null)[] {
  const offset = (typeof record.utc_offset_seconds === 'number' ? record.utc_offset_seconds : 0) * 1000
  const current = (record.current as Record<string, unknown> | undefined)?.time
  const firstInstant = times.find((t): t is number => typeof t === 'number' && Number.isFinite(t))
  const anchor = typeof current === 'number' && Number.isFinite(current) ? current * 1000 : (firstInstant ?? 0) * 1000
  const zone = zoneOffsets(record.timezone)
  const base = zone?.(anchor) ?? null
  return times.map((time) => {
    if (typeof time === 'number' && Number.isFinite(time)) {
      const at = time * 1000
      const here = zone && base !== null ? zone(at) : null
      return { time: wallClock(at + offset + (here === null || base === null ? 0 : here - base)), at }
    }
    if (typeof time !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(time)) return null
    return { time, at: Date.parse(time + ':00Z') - offset }
  })
}

/**
 * Reads Open-Meteo's answer into hours, dropping the trailing hours where the model has nothing (the HRDPS stops
 * at 48 h). Throws `POINT_FORECAST_UNAVAILABLE`, or Open-Meteo's own reason, for anything else.
 */
export function readPointForecast(data: unknown, model: PointModelKey): PointForecast {
  const record = (data ?? {}) as Record<string, unknown>
  if (record.error === true && typeof record.reason === 'string') throw Error(record.reason)
  const hourly = record.hourly as Record<string, unknown> | undefined
  if (!hourly || !Array.isArray(hourly.time)) throw Error(POINT_FORECAST_UNAVAILABLE)
  const placed = hourTimes(record, hourly.time as unknown[])
  const hours: PointForecastHour[] = []
  placed.forEach((when, i) => {
    if (!when) return
    const { time, at } = when
    const temperature = numberAt(hourly.temperature_2m, i)
    const wind = numberAt(hourly.wind_speed_10m, i)
    const humidity = numberAt(hourly.relative_humidity_2m, i)
    const given = numberAt(hourly.apparent_temperature, i)
    hours.push({
      time,
      at,
      temperature,
      feelsLike:
        given ??
        (temperature === null
          ? null
          : apparentTemperature({ airC: temperature, windKmh: wind, humidityPercent: humidity })),
      precipitation: numberAt(hourly.precipitation, i),
      snowfall: numberAt(hourly.snowfall, i),
      wind,
      gusts: numberAt(hourly.wind_gusts_10m, i),
      freezingLevel: numberAt(hourly.freezing_level_height, i),
    })
  })
  let last = hours.length
  while (last > 0 && hours[last - 1].temperature === null && hours[last - 1].precipitation === null) last -= 1
  const kept = hours.slice(0, last)
  if (!kept.length) throw Error(POINT_FORECAST_UNAVAILABLE)
  return {
    model,
    latitude: typeof record.latitude === 'number' ? record.latitude : NaN,
    longitude: typeof record.longitude === 'number' ? record.longitude : NaN,
    timezone: zoneName(record.timezone, record.timezone_abbreviation),
    elevation: typeof record.elevation === 'number' ? record.elevation : null,
    hours: kept,
    hasFreezingLevel: kept.some((hour) => hour.freezingLevel !== null),
  }
}

/** Totals over the chart's hours, for a line under it. */
export function pointForecastTotals(forecast: PointForecast): {
  precipitation: number
  snowfall: number
  maxGust: number | null
  min: number | null
  max: number | null
} {
  let precipitation = 0
  let snowfall = 0
  let maxGust: number | null = null
  let min: number | null = null
  let max: number | null = null
  for (const hour of forecast.hours) {
    precipitation += hour.precipitation ?? 0
    snowfall += hour.snowfall ?? 0
    if (hour.gusts !== null) maxGust = Math.max(maxGust ?? -Infinity, hour.gusts)
    if (hour.temperature !== null) {
      min = Math.min(min ?? Infinity, hour.temperature)
      max = Math.max(max ?? -Infinity, hour.temperature)
    }
  }
  return { precipitation, snowfall, maxGust, min, max }
}
