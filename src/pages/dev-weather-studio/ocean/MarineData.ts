import { validPoint, type WeatherPoint } from '../inspector/locations'
import { HOUR } from '../time'

export const MARINE_SOURCE = 'https://open-meteo.com/en/docs/marine-weather-api'
const ENDPOINT = 'https://marine-api.open-meteo.com/v1/marine'
const HOURS = 48

const units = {
  wave_height: 'm',
  wave_direction: '°',
  wave_period: 's',
  swell_wave_height: 'm',
  swell_wave_direction: '°',
  swell_wave_period: 's',
  wind_wave_height: 'm',
  wind_wave_direction: '°',
  wind_wave_period: 's',
  ocean_current_velocity: 'km/h',
  ocean_current_direction: '°',
  sea_surface_temperature: '°C',
}
type Field = keyof typeof units
const fields = Object.keys(units) as Field[]

export interface MarineSeries {
  centre: WeatherPoint
  cell: WeatherPoint
  times: number[]
  values: Record<Field, number[]>
  current: number
}

const INVALID = 'The marine forecast has unexpected times, units or values.'

/** Preserve nulls as gaps, including missing swell components and current bearings. */
export function parseMarine(payload: unknown, centre: WeatherPoint, now: number): MarineSeries {
  const data = payload as {
    latitude: number
    longitude: number
    hourly?: Record<string, unknown>
    hourly_units?: Record<string, string>
  } | null
  const times = data?.hourly?.time
  if (
    !data ||
    !validPoint(data.latitude, data.longitude) ||
    data.hourly_units?.time !== 'unixtime' ||
    !Array.isArray(times) ||
    !times.length ||
    times.length > HOURS ||
    !times.every((t, i) => Number.isSafeInteger(t) && t % 3600 === 0 && (!i || t - times[i - 1] === 3600))
  )
    throw new Error(INVALID)
  const current = times.indexOf(Math.floor(now / HOUR) * 3600)
  if (current < 0 || current > 1) throw new Error('The marine forecast is out of date. Try again later.')
  const values = {} as MarineSeries['values']
  for (const field of fields) {
    const raw = data.hourly?.[field]
    if (!Array.isArray(raw) || raw.length !== times.length || data.hourly_units[field] !== units[field])
      throw new Error(INVALID)
    values[field] = raw.map((value) => {
      if (value == null) return NaN
      if (!Number.isFinite(value) || (units[field] !== '°C' && value < 0) || (units[field] === '°' && value > 360))
        throw new Error(INVALID)
      return value
    })
  }
  if (!values.wave_height.some(Number.isFinite))
    throw new Error('No wave forecast here. Centre the map over open water and try again.')
  return {
    centre,
    cell: { lat: data.latitude, lng: data.longitude },
    times: times.map((t) => t * 1000),
    values,
    current,
  }
}

let cached: { url: string; expires: number; series: MarineSeries } | undefined

/** Called only by Sample centre. The marine endpoint uses its own live UTC clock. */
export async function loadMarine({ lat, lng }: WeatherPoint, signal: AbortSignal): Promise<MarineSeries> {
  signal.throwIfAborted()
  // MapLibre may return longitudes outside ±180° when viewing Niño 4.
  const centre = { lat, lng: lng - 360 * Math.floor((lng + 180) / 360) }
  if (!validPoint(centre.lat, centre.lng)) throw new Error('Choose a valid point on the ocean.')
  const url =
    `${ENDPOINT}?latitude=${lat.toFixed(4)}&longitude=${centre.lng.toFixed(4)}` +
    `&hourly=${fields.join(',')}&timeformat=unixtime&forecast_hours=${HOURS}&cell_selection=sea`
  if (cached?.url === url && cached.expires > Date.now()) return cached.series
  const deadline = AbortSignal.timeout(30_000)
  try {
    const response = await fetch(url, {
      signal: typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, deadline]) : signal,
      cache: 'no-store',
    })
    if (!response.ok)
      throw new Error('Open-Meteo Marine is unavailable (HTTP ' + response.status + '). Try again later.')
    const payload: unknown = await response.json()
    signal.throwIfAborted()
    const now = Date.now()
    const series = parseMarine(payload, centre, now)
    cached = { url, series, expires: Math.min(now + 600_000, series.times[series.current] + HOUR) }
    return series
  } catch (error) {
    signal.throwIfAborted()
    if (deadline.aborted) throw new Error('The marine forecast timed out. Try again later.')
    if (error instanceof TypeError || error instanceof SyntaxError)
      throw new Error('Could not read the Open-Meteo Marine forecast. Try again later.')
    throw error
  }
}
