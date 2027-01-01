/** A map point in GeoJSON order. The optional label is only for display. */
export type LocalWeatherProps = { at: readonly [number, number]; location?: string }

export function weatherLocation({ at: [lon, lat], location }: LocalWeatherProps) {
  return (
    location?.trim() ||
    Math.abs(lat).toFixed(2) +
      '°' +
      (lat < 0 ? 'S' : 'N') +
      '  ' +
      Math.abs(lon).toFixed(2) +
      '°' +
      (lon < 0 ? 'W' : 'E')
  )
}

// Open-Meteo forecast API and WMO conditions, https://open-meteo.com/en/docs
// Forecast a map point in its time zone. Never send a GPS fix or the
// feature name, and never fetch a URL supplied by an imported package.
export function forecastUrl([lon, lat]: LocalWeatherProps['at']) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90)
    throw Error('Invalid forecast location.')
  return (
    'https://api.open-meteo.com/v1/forecast?latitude=' +
    lat.toFixed(2) +
    '&longitude=' +
    lon.toFixed(2) +
    '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,sunset&timezone=auto&forecast_days=4'
  )
}

export const weatherCredit = {
  label: 'Weather by Open-Meteo',
  url: 'https://open-meteo.com/',
  licence: 'https://creativecommons.org/licenses/by/4.0/',
  note: 'Model forecast for the map location, rounded for display. Times are local. Daily precipitation includes rain and snow as water equivalent.',
}

// Icons and colour communicate the same categories as the text on both platforms.
// Daily forecasts use a daytime icon. Only current conditions have an is_day flag.
const weatherCodes = {
  0: ['Clear', 'sun'],
  1: ['Mostly clear', 'sun'],
  2: ['Partly cloudy', 'partly'],
  3: ['Overcast', 'cloud'],
  45: ['Fog', 'fog'],
  48: ['Freezing fog', 'fog'],
  51: ['Light drizzle', 'drizzle'],
  53: ['Drizzle', 'drizzle'],
  55: ['Heavy drizzle', 'drizzle'],
  56: ['Freezing drizzle', 'sleet'],
  57: ['Freezing drizzle', 'sleet'],
  61: ['Light rain', 'rain'],
  63: ['Rain', 'rain'],
  65: ['Heavy rain', 'rain'],
  66: ['Freezing rain', 'sleet'],
  67: ['Heavy freezing rain', 'sleet'],
  71: ['Light snow', 'snow'],
  73: ['Snow', 'snow'],
  75: ['Heavy snow', 'snow'],
  77: ['Snow grains', 'snow'],
  80: ['Light showers', 'rain'],
  81: ['Showers', 'rain'],
  82: ['Heavy showers', 'rain'],
  85: ['Snow showers', 'snow'],
  86: ['Heavy snow showers', 'snow'],
  95: ['Thunderstorms', 'storm'],
  96: ['Thunderstorms with hail', 'storm'],
  99: ['Thunderstorms with hail', 'storm'],
} as const

export type WeatherIcon = (typeof weatherCodes)[keyof typeof weatherCodes][1] | 'moon' | 'nightCloud' | 'unknown'
function conditions(code: unknown, isDay?: unknown): { condition: string; icon: WeatherIcon } {
  if (typeof code !== 'number' || !(code in weatherCodes)) return { condition: 'Unavailable', icon: 'unknown' }
  const [condition, icon] = weatherCodes[code as keyof typeof weatherCodes]
  if (isDay === 0 && (icon === 'sun' || icon === 'partly'))
    return { condition, icon: icon === 'sun' ? 'moon' : 'nightCloud' }
  return { condition, icon }
}

export function weatherColors(dark: boolean) {
  const water = dark ? '#79c5ff' : '#1267ae'
  const ice = dark ? '#74e0f3' : '#007d95'
  const sun = dark ? '#ffc65b' : '#bd6700'
  const cloud = dark ? '#bacde5' : '#526983'
  const moon = dark ? '#c9c3ff' : '#6254ae'
  const icons: Record<WeatherIcon, string> = {
    sun,
    moon,
    partly: sun,
    nightCloud: moon,
    cloud,
    fog: cloud,
    drizzle: water,
    rain: water,
    sleet: ice,
    snow: ice,
    storm: dark ? '#d9a9ff' : '#8446bc',
    unknown: cloud,
  }
  return { icons, water, high: dark ? '#ffb093' : '#b5471c', low: water, sunset: sun }
}

const temperature = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) + '°' : '—')
function time(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)) return '—'
  const h = Number(value.slice(11, 13))
  return (h % 12 || 12) + value.slice(13) + (h < 12 ? ' am' : ' pm')
}
export const weatherUnavailable = 'Forecast unavailable. Check your connection and try again.'
export function readForecast(data: unknown) {
  const { current: c, daily: d } = (data ?? {}) as {
    current?: Record<string, unknown>
    daily?: Record<string, unknown>
  }
  if (
    !c ||
    !d ||
    !Array.isArray(d.time) ||
    typeof c.temperature_2m !== 'number' ||
    typeof c.time !== 'string' ||
    d.time[0] !== c.time.slice(0, 10)
  )
    throw Error(weatherUnavailable)
  const days = d.time.slice(0, 4).map((date: unknown, i: number) => {
    if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date)) throw Error(weatherUnavailable)
    const value = (key: string): unknown => (Array.isArray(d[key]) ? d[key][i] : undefined)
    const mm = value('precipitation_sum')
    const day = new Date(date + 'T12:00:00Z')
    return {
      date,
      day: i ? day.toLocaleDateString('en-CA', { weekday: 'short', timeZone: 'UTC' }) : 'Today',
      high: temperature(value('temperature_2m_max')),
      low: temperature(value('temperature_2m_min')),
      ...conditions(value('weather_code')),
      precip: typeof mm === 'number' ? +mm.toFixed(1) + ' mm' : '—',
      sunset: time(value('sunset')),
    }
  })
  return {
    days,
    temperature: temperature(c.temperature_2m),
    feels: temperature(c.apparent_temperature),
    ...conditions(c.weather_code, c.is_day),
    humidity: typeof c.relative_humidity_2m === 'number' ? Math.round(c.relative_humidity_2m) + '%' : '—',
    at: time(c.time),
    date: days[0].date,
  }
}

export type LocalForecast = ReturnType<typeof readForecast>
/**
 * The readout's lines. `display` (the reader's setting, `TemperatureDisplay`) picks the large number: the air
 * temperature, or the apparent one; `other` is then the line beside it with the one not led with.
 */
export function weatherLines(w: LocalForecast, display: 'air' | 'feels-like' = 'air') {
  const today = w.days[0]
  const feelsLead = display === 'feels-like' && w.feels !== '—'
  return {
    temperature: (feelsLead ? w.feels : w.temperature) + 'C',
    condition: w.condition,
    icon: w.icon,
    feels: 'Feels ' + w.feels,
    other: feelsLead ? 'Air ' + w.temperature + 'C' : 'Feels ' + w.feels,
    lead: feelsLead ? ('feels-like' as const) : ('air' as const),
    high: today.high,
    low: today.low,
    humidity: 'Humidity ' + w.humidity,
    sunset: 'Sunset ' + today.sunset,
    time:
      new Date(w.date + 'T12:00:00Z').toLocaleDateString('en-CA', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }) +
      ' · ' +
      w.at +
      ' local time',
    days: w.days.slice(1),
  }
}

// Successful forecasts only, in memory for five minutes. A failed or cancelled
// request must never prevent an immediate retry. The URL contains only the
// rounded location and fixed fields, so nearby features can share a read.
export function createForecastReader() {
  const recent = new Map<string, { at: number; data: LocalForecast }>()
  return async (url: string, now: number, request: () => Promise<unknown>) => {
    const cached = recent.get(url)
    if (cached && now >= cached.at && now - cached.at < 5 * 60_000) return cached.data
    const data = readForecast(await request())
    recent.delete(url)
    if (recent.size >= 32) recent.delete(recent.keys().next().value!)
    recent.set(url, { at: now, data })
    return data
  }
}
