/** Portably describe and decode each read. All snow amounts in cm, temperatures °C,
 * wind km/h from true north, time in epoch milliseconds and the hill's local clock. */
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import { alertsUrl, groupAlerts, readAlerts } from './alerts'
import { hourTimes, numberAt } from './pointForecast'

export const HOUR = 3_600_000
export const FORECAST_HOURS = 7 * 24
export type Location = readonly [longitude: number, latitude: number]
export interface SkiHour {
  time: string
  at: number
  temperature: number | null
  snow: number | null
  depth: number | null
  wind: number | null
  gust: number | null
  from: number | null
}
export interface SnowPoint {
  location: Location
  elevation: number | null
  hours: SkiHour[]
}

export interface WeatherRequest<T> {
  url: string
  read: (json: unknown) => T
}
const model = 'gem_seamless'
const fields = {
  temperature_2m: '°C',
  snowfall: 'cm',
  snow_depth: 'm',
  wind_speed_10m: 'km/h',
  wind_direction_10m: '°',
  wind_gusts_10m: 'km/h',
}

function coordinates(points: readonly Location[]) {
  if (!points.length || points.some(([x, y]) => !Number.isFinite(x + y) || Math.abs(x) > 180 || Math.abs(y) > 90))
    throw Error('Invalid ski hill.')
  const list = (axis: 0 | 1) => points.map((p) => p[axis].toFixed(2)).join(',')
  return 'latitude=' + list(1) + '&longitude=' + list(0) + '&models=' + model + '&timezone=America%2FVancouver'
}

function answers(json: unknown, points: readonly Location[]) {
  const rows = Array.isArray(json) ? json : [json]
  if (rows.length !== points.length) throw Error('Missing weather locations.')
  return rows.map((value, i) => {
    const row = value as Record<string, unknown>
    const { latitude, longitude } = row
    if (
      typeof latitude !== 'number' ||
      typeof longitude !== 'number' ||
      !Number.isFinite(latitude + longitude) ||
      Math.abs(latitude - points[i][1]) > 0.25 ||
      Math.abs(longitude - points[i][0]) > 0.25
    )
      throw Error('Unexpected forecast location.')
    return { row, location: [longitude, latitude] as Location }
  })
}

/** One call for all requested grid samples. Eight local days allow 168 hours from any start hour. */
export function snowForecast(points: readonly Location[], pastDays = 31): WeatherRequest<SnowPoint[]> {
  return {
    url:
      'https://api.open-meteo.com/v1/forecast?' +
      coordinates(points) +
      '&hourly=' +
      Object.keys(fields).join(',') +
      '&wind_speed_unit=kmh&timeformat=unixtime&current=temperature_2m&forecast_days=8&past_days=' +
      pastDays,
    read: (json) =>
      answers(json, points).map(({ row, location }) => {
        const hourly = row.hourly as Record<string, unknown>
        const units = row.hourly_units as Record<string, unknown>
        if (
          !Array.isArray(hourly?.time) ||
          !hourly.time.length ||
          hourly.time.some((t) => typeof t !== 'number') ||
          Object.entries(fields).some(([key, unit]) => hourly[key] != null && units?.[key] !== unit)
        )
          throw Error('Unexpected hourly forecast or units.')
        const times = hourTimes(row, hourly.time)
        const hours = times.map((when, i) => {
          if (!when || (i && when.at !== (times[i - 1]?.at ?? 0) + HOUR)) throw Error('Missing forecast hour.')
          const at = (field: keyof typeof fields) => numberAt(hourly[field], i)
          const depth = at('snow_depth')
          return {
            ...when,
            temperature: at('temperature_2m'),
            snow: at('snowfall'),
            depth: depth == null ? null : depth * 100,
            wind: at('wind_speed_10m'),
            gust: at('wind_gusts_10m'),
            from: at('wind_direction_10m'),
          }
        })
        return { location, elevation: typeof row.elevation === 'number' ? row.elevation : null, hours }
      }),
  }
}

export const hourIndex = (point: SnowPoint, instant: number) =>
  point.hours.findIndex((h) => h.at <= instant && instant < h.at + HOUR)

/** Snowfall is for the preceding hour. A gap cannot contribute a zero to a total. */
export function snowfall(point: SnowPoint, end: number, hours: number) {
  const first = end - hours + 1
  if (first < 0 || end >= point.hours.length || hours < 1 || !Number.isInteger(hours) || !Number.isInteger(end))
    return null
  let cm = 0
  for (let i = first; i <= end; i++) {
    const h = point.hours[i]
    if (h.snow === null || h.at !== point.hours[end].at - (end - i) * HOUR) return null
    cm += h.snow
  }
  return cm
}

export function depthTrend(point: SnowPoint, end: number) {
  const byDate = new Map<string, number | null>()
  // Use the last available hour of each local day, including today so far.
  for (const hour of point.hours.slice(0, end + 1)) byDate.set(hour.time.slice(0, 10), hour.depth)
  return [...byDate].slice(-30).map(([date, value]) => ({ date, value }))
}

export function hillWarnings([lng, lat]: Location, now: number) {
  const edge = (n: number) => Number(n.toFixed(6))
  return {
    url: alertsUrl([edge(lng - 0.005), edge(lat - 0.005), edge(lng + 0.005), edge(lat + 0.005)]),
    read(json: unknown) {
      const features = readAlerts(json).features
      const raw = json as { features: unknown[]; numberMatched?: number }
      if (features.length !== raw.features.length || (raw.numberMatched ?? 0) > features.length)
        throw Error('Incomplete weather alerts.')
      return groupAlerts(
        features
          .filter((feature) => {
            const a = feature.properties
            if (/\b(?:cancel(?:led|ed)?|ended|expired)\b/i.test(a.status)) return false
            if ([a.expires, a.eventEnds].some((time) => time && Date.parse(time) <= now)) return false
            return booleanPointInPolygon({ type: 'Point', coordinates: [lng, lat] }, feature)
          })
          .map((f) => f.properties),
      )
    },
  }
}

const dayMs = 24 * HOUR
const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10)
/** Comparable winters, 1 October to 31 May, stopping at the last complete local day. */
export function seasonSnow(points: readonly Location[], today: string, previous = 0) {
  const year = Number(today.slice(0, 4)) - (today.slice(5) < '10-01' ? 1 : 0) - previous
  const first = Date.UTC(year, 9, 1)
  const last = Math.min(Date.UTC(year + 1, 4, 31), Date.parse(today + 'T00:00Z') - dayMs)
  if (last < first) return null
  const days = 1 + (last - first) / dayMs
  return {
    season: year + '/' + String(year + 1).slice(-2),
    through: isoDate(last),
    url:
      'https://historical-forecast-api.open-meteo.com/v1/forecast?' +
      coordinates(points) +
      '&daily=snowfall_sum&start_date=' +
      isoDate(first) +
      '&end_date=' +
      isoDate(last),
    read: (json: unknown) =>
      answers(json, points).map(({ row }) => {
        const daily = row.daily as { time?: string[]; snowfall_sum?: unknown[] }
        if ((row.daily_units as Record<string, string>)?.snowfall_sum !== 'cm' || daily?.time?.length !== days)
          return null
        let total = 0
        for (let i = 0; i < days; i++) {
          const value = numberAt(daily.snowfall_sum, i)
          if (daily.time[i] !== isoDate(first + i * dayMs) || value === null || value < 0) return null
          total += value
        }
        return total
      }),
  }
}
