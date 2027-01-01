import type { TimelineBucket } from '@pgmaps/geo-toolkit/calculations/timeline'

import { resolvePaletteScale } from '@/lib/paletteScale'

// Fixed display classes keep the colours comparable across hours. They
// describe the field magnitude, never a flight limit or operating category.
function scale(breaks: number[], colors: string[]) {
  return resolvePaletteScale({
    classification: 'manual',
    domain: [breaks[0] - 1, breaks[breaks.length - 1] + 1],
    breaks,
    colors,
    classes: colors.length,
    missingColor: 'transparent',
  })
}

export type Site = { lng: number; lat: number }
export const FORECAST = {
  wind: {
    scale: scale([1, 3, 6, 10], ['#e0f2fe', '#7dd3fc', '#0891b2', '#245196', '#4c1d95']),
    label: 'Wind',
    field: 'wind_speed_10m',
    unit: 'm/s',
    detail: '10 m wind · arrows show flow',
  },
  temperature: {
    scale: scale([-10, 0, 10, 20], ['#4338ca', '#93c5fd', '#ccfbf1', '#fde68a', '#f97316']),
    label: 'Temperature',
    field: 'temperature_2m',
    unit: '°C',
    detail: 'Air temperature at 2 m',
  },
  precipitation: {
    scale: scale([0.1, 1, 3, 6], ['#f8fafc', '#a5f3fc', '#2dd4bf', '#0284c7', '#3730a3']),
    label: 'Precipitation',
    field: 'precipitation',
    unit: 'mm',
    detail: 'Total over the preceding hour',
  },
  pressure: {
    scale: scale([995, 1005, 1015, 1025], ['#7c3aed', '#c4b5fd', '#e0f2fe', '#5eead4', '#0284c7']),
    label: 'Pressure',
    field: 'pressure_msl',
    unit: 'hPa',
    detail: 'Mean sea level pressure',
  },
} as const
export type Metric = keyof typeof FORECAST
export type WeatherLayer = Metric | 'radar' | 'off'
export const HEIGHTS = [10, 20, 80, 120, 180] as const
export type Height = (typeof HEIGHTS)[number]
type ModelHeight = Exclude<Height, 20>
type Field =
  | (typeof FORECAST)[Metric]['field']
  | `wind_${'speed' | 'direction'}_${ModelHeight}m`
  | 'wind_gusts_10m'
  | 'visibility'
  | 'relative_humidity_2m'
  | 'weather_code'
  | 'cloud_cover'
  | 'apparent_temperature'
  | 'uv_index'
export type Sample = {
  latitude: number
  longitude: number
  daily?: { sunrise: (number | null)[]; sunset: (number | null)[] }
  hourly: { time: number[] } & Partial<Record<Field, (number | null)[]>>
}
const fields: Field[] = [
  ...Object.values(FORECAST).map((m) => m.field),
  'wind_direction_10m',
  'wind_gusts_10m',
  'visibility',
  'relative_humidity_2m',
  'weather_code',
  'cloud_cover',
  'apparent_temperature',
  'uv_index',
  'wind_speed_80m',
  'wind_direction_80m',
  'wind_speed_120m',
  'wind_direction_120m',
  'wind_speed_180m',
  'wind_direction_180m',
]

// Ask once per pin, never on pan, zoom, layer change or playback. The pin is
// first. The other requests sample roughly every 12 km, not a continuous field.
export function forecastUrl({ lat, lng }: Site) {
  const points = [{ lat, lng }]
  const dx = 0.11 / Math.cos((lat * Math.PI) / 180)
  for (let y = -2; y <= 2; y++) {
    for (let x = -2; x <= 2; x++) {
      if (!x && !y) continue
      const latitude = lat + y * 0.11
      if (Math.abs(latitude) <= 85.05) points.push({ lat: latitude, lng: ((lng + x * dx + 540) % 360) - 180 })
    }
  }
  const params = new URLSearchParams({
    latitude: points.map((p) => p.lat.toFixed(4)).join(','),
    longitude: points.map((p) => p.lng.toFixed(4)).join(','),
    hourly: fields.join(','),
    forecast_days: '5',
    daily: 'sunrise,sunset',
    timezone: 'America/Vancouver',
    timeformat: 'unixtime',
    wind_speed_unit: 'ms',
  })
  return 'https://api.open-meteo.com/v1/forecast?' + params
}

export function parseForecast(data: unknown): Sample[] {
  if (!Array.isArray(data) || !data.length) throw Error('No forecast')
  const samples: Sample[] = data
  const times = samples[0]?.hourly?.time
  if (!Array.isArray(times) || !times.length || !times.every(Number.isFinite)) throw Error('Missing forecast times')
  return samples.filter((sample, index) => {
    const valid =
      Number.isFinite(sample?.latitude) &&
      Number.isFinite(sample?.longitude) &&
      times.every((t, i) => sample.hourly?.time?.[i] === t)
    if (!valid && index === 0) throw Error('Missing site forecast')
    return valid
  })
}

export function reading(sample: Sample | undefined, field: Field, hour: number) {
  const value = sample?.hourly[field]?.[hour]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function formatReading(value: number | null, unit: string, digits = 1) {
  return value === null ? '—' : value.toFixed(digits) + ' ' + unit
}

const dayTime = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Vancouver',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const time = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Vancouver',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
export function buckets(seconds: number[]): TimelineBucket[] {
  return seconds.map((stamp) => {
    const date = new Date(stamp * 1000)
    return {
      key: String(stamp),
      start: date,
      end: date,
      label: dayTime.format(date) + ' PT',
      tickLabel: time.format(date),
      periodStart: false,
    }
  })
}

export type Frame = { time: number; path: string }
export const RADAR_URL = 'https://api.rainviewer.com/public/weather-maps.json'
export function parseRadar(data: unknown): Frame[] {
  // Only observed frames. Never substitute a forecast timestamp for missing radar.
  const past = (data as { radar?: { past?: Frame[] } })?.radar?.past
  const frames = Array.isArray(past)
    ? past.filter((f) => Number.isFinite(f?.time) && /^\/v2\/radar\/[\w-]+$/.test(f.path))
    : []
  if (!frames.length) throw Error('No radar frames')
  return frames.sort((a, b) => a.time - b.time)
}

export function windAt(
  sample: Sample | undefined,
  hour: number,
  height: Height,
): { speed: number | null; from: number | null } {
  if (height !== 20)
    return {
      speed: reading(sample, `wind_speed_${height}m`, hour),
      from: reading(sample, `wind_direction_${height}m`, hour),
    }
  // Estimate at 20 m using the log-height fraction log(20/10) / log(80/10) = 1/3.
  // Interpolate vector components to preserve bearings that cross north.
  const low = windAt(sample, hour, 10),
    high = windAt(sample, hour, 80)
  if (low.speed === null || high.speed === null || low.from === null || high.from === null)
    return { speed: null, from: null }
  const a = (low.from * Math.PI) / 180,
    b = (high.from * Math.PI) / 180
  const x = (2 * low.speed * Math.sin(a) + high.speed * Math.sin(b)) / 3
  const y = (2 * low.speed * Math.cos(a) + high.speed * Math.cos(b)) / 3
  const speed = Math.hypot(x, y)
  return speed < 1e-8 ? { speed: 0, from: null } : { speed, from: ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360 }
}

export function metricAt(sample: Sample, metric: Metric, hour: number, height: Height) {
  return metric === 'wind' ? windAt(sample, hour, height).speed : reading(sample, FORECAST[metric].field, hour)
}

export function clock(stamp: number | null | undefined) {
  return stamp != null && Number.isFinite(stamp) ? time.format(stamp * 1000) : '—'
}

const dayLabel = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver', weekday: 'short', day: 'numeric' })
export function forecastDays(times: number[]) {
  const days: { label: string; start: number; end: number }[] = []
  times.forEach((stamp, i) => {
    const label = dayLabel.format(stamp * 1000)
    const day = days.at(-1)
    if (!day || day.label !== label) days.push({ label, start: i, end: i + 1 })
    else day.end = i + 1
  })
  return days
}

export function currentHour(times: number[], now: number) {
  const i = times.findIndex((t) => t <= now && now < t + 3600)
  return i < 0 ? 0 : i
}

export function conditions(code: number | null) {
  if (code === null) return '—'
  if (code <= 3) return ['Clear', 'Mainly clear', 'Partly cloudy', 'Overcast'][code] ?? '—'
  if (code === 45 || code === 48) return 'Fog'
  if (code >= 51 && code <= 55) return 'Drizzle'
  if (code === 56 || code === 57) return 'Freezing drizzle'
  if (code >= 61 && code <= 65) return 'Rain'
  if (code === 66 || code === 67) return 'Freezing rain'
  if (code >= 71 && code <= 77) return 'Snow'
  if (code >= 80 && code <= 82) return 'Rain showers'
  if (code === 85 || code === 86) return 'Snow showers'
  if (code === 95) return 'Thunderstorm'
  if (code === 96 || code === 99) return 'Storm with hail'
  return '—'
}
