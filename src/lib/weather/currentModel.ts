/**
 * The current hour's modelled temperature and wind for one map point, from Open-Meteo. Send a mapped place, never the
 * reader's position, and only when the reader asks (`docs/agent-rules/weather-studio.md`).
 */
import { object } from '@/lib/jsonGuards'

export function currentModelUrl({ lat, lng }: { lat: number; lng: number }) {
  return `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lng.toFixed(2)}&current=temperature_2m,wind_speed_10m&timeformat=unixtime`
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** Throws unless the answer confirms its units and time. A missing wind stays `null`, never calm. */
export function readCurrentModel(data: Record<string, unknown>) {
  const units = object(data.current_units, 'Weather units')
  const current = object(data.current, 'Model weather')
  if (
    units.time !== 'unixtime' ||
    units.temperature_2m !== '°C' ||
    !finite(current.time) ||
    !finite(current.temperature_2m)
  )
    throw Error('No model temperature with confirmed units and time.')
  const speed = current.wind_speed_10m
  return {
    at: current.time * 1000,
    temperature: current.temperature_2m,
    wind: units.wind_speed_10m === 'km/h' && finite(speed) && speed >= 0 ? speed : null,
  }
}

/** Ask for a direction and humidity only when composing a wind diagram. */
export function windModelUrl(site: { lat: number; lng: number }) {
  return currentModelUrl(site).replace('&timeformat=', ',wind_direction_10m,relative_humidity_2m&timeformat=')
}

export function readWindModel(data: Record<string, unknown>) {
  const base = readCurrentModel(data)
  const units = object(data.current_units, 'Weather units')
  const current = object(data.current, 'Model weather')
  const bearing = current.wind_direction_10m,
    humidity = current.relative_humidity_2m
  if (!Number.isFinite(base.at) || base.temperature < -100 || base.temperature > 90)
    throw Error('The model time or temperature is outside the supported range.')
  if (
    base.wind === null ||
    base.wind / 3.6 > 120 ||
    !finite(bearing) ||
    bearing < 0 ||
    bearing > 360 ||
    units.wind_direction_10m !== '°'
  )
    throw Error('No model wind with confirmed units and direction.')
  return {
    asOf: base.at,
    temperature: base.temperature,
    speed: base.wind / 3.6,
    bearing,
    humidity:
      units.relative_humidity_2m === '%' && finite(humidity) && humidity >= 0 && humidity <= 100 ? humidity : null,
  }
}
