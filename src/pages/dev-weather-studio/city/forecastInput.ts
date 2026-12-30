import { pointForecastUrl, readPointForecast } from '../inspector/pointForecast'
import type { PointHour } from '../inspector/measurements'
import { dateLabel, HOUR } from '../time'
import type { CityLocation, CityScenario } from './types'

export type ForecastMode = 'wind' | 'rain'
export interface CityForecastHour {
  time: number
  label: string
  values?: Partial<CityScenario>
  warning?: string
}

const MODEL = 'best_match'
const HOURS = 24

/** Ask for one extra timestamp. Wind is instantaneous at the timestamp,
 * whereas rain accumulates over the preceding hour. */
export function cityForecastUrl(location: CityLocation) {
  const url = new URL(pointForecastUrl(location, MODEL))
  const params = url.searchParams
  // A rounded 0.01° point can lie outside this 1 km scene.
  params.set('latitude', location.lat.toFixed(4))
  params.set('longitude', location.lng.toFixed(4))
  params.set('timezone', 'GMT')
  params.set('forecast_hours', String(HOURS + 1))
  params.set('hourly', 'wind_speed_10m,wind_direction_10m,rain,showers,precipitation')
  params.set('precipitation_unit', 'mm')
  return url.href
}

function windInput({ wind: speed, direction: bearing }: PointHour) {
  // North can be encoded as either 360° or 0°.
  const direction = bearing === 360 ? 0 : bearing
  // Calm has no bearing. Leave the inactive direction slider unchanged.
  if (speed === 0) return { label: 'Calm', values: { speed } }
  if (!Number.isFinite(speed) || !Number.isFinite(direction))
    return { label: 'Unavailable', warning: 'Wind speed or direction is missing.' }
  const label = `${speed} km/h from ${direction}°`
  if (speed < 0 || speed > 150 || direction < 0 || direction > 359)
    return { label, warning: 'Choose an hour within 0–150 km/h and 0–359°.' }
  return { label, values: { speed, direction } }
}

function rainInput(hour: PointHour, showers: unknown) {
  // Open-Meteo reports large-scale rain and convective showers separately.
  // Total precipitation also includes snow. Use it only as a consistency
  // check, allowing rounding of the three fields to the nearest 0.1 mm.
  const missing = { label: 'Unavailable', warning: 'Rain or shower data is missing or inconsistent.' }
  if (
    !Number.isFinite(hour.rain) ||
    hour.rain < 0 ||
    typeof showers !== 'number' ||
    !Number.isFinite(showers) ||
    showers < 0
  )
    return missing
  const rain = Number((hour.rain + showers).toPrecision(12))
  if (Number.isFinite(hour.precipitation) && rain > hour.precipitation + 0.15) return missing
  const label = `${rain} mm/h`
  if (rain > 250) return { label, warning: 'Choose an hour within 0–250 mm/h.' }
  return { label, values: { rain } }
}

interface ExtraFields {
  hourly?: { showers?: unknown[] }
  hourly_units?: { time?: string; showers?: string }
}

/** Anchor the picker to the retrieval clock, independent of the map replay.
 * Preserve missing hours so a user can see which input is unavailable. */
export function cityForecastHours(data: unknown, mode: ForecastMode, now: number): CityForecastHour[] {
  const { hours } = readPointForecast(data, MODEL).primary
  const reply = data as ExtraFields
  const start = Math.floor(now / HOUR) * HOUR
  const first = hours[0].time
  if (
    reply.hourly_units?.time !== 'unixtime' ||
    first % HOUR !== 0 ||
    first > start ||
    first < start - HOUR ||
    hours.length > HOURS + 1
  )
    throw new Error('Invalid hourly forecast')
  const showers = reply.hourly_units.showers === 'mm' ? reply.hourly?.showers : undefined
  const result: CityForecastHour[] = []
  for (const [i, hour] of hours.entries()) {
    if (hour.time < start || (mode === 'rain' && hour.time === start)) continue
    const input = mode === 'wind' ? windInput(hour) : rainInput(hour, Array.isArray(showers) ? showers[i] : undefined)
    result.push({ ...input, time: hour.time, label: dateLabel(hour.time, 'utc', 'short') + ' · ' + input.label })
    if (result.length === HOURS) break
  }
  if (!result.length) throw new Error('No current forecast hours')
  return result
}
