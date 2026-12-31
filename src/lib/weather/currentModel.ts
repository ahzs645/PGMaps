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
