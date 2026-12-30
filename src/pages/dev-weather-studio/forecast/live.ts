import { HOURLY_UNITS, PAST_HOURS, VISIBLE_HISTORY, levelName, type GridRequest } from './request'
import { buildRun, type ForecastSlice } from './run'
import { FORECAST_MODELS, WIND_LEVELS, type ForecastRun } from './types'

type Hourly = Record<string, unknown>
interface Location {
  location_id?: number
  hourly?: Hourly
  hourly_units?: Record<string, string>
}

const INVALID = 'Open-Meteo returned an incomplete or inconsistent forecast.'

/** A model can omit fields (e.g. AIFS gusts). Preserve nulls as gaps, never zeroes. */
function readSeries(data: unknown, count: number, hours: number) {
  if (!Array.isArray(data) || data.length !== count) throw new Error(INVALID)
  const points = data.map((value: unknown, i) => {
    const point = value as Location | null
    // The first sample can omit its zero ID. All other IDs must be in request order.
    if (!point?.hourly || (point.location_id ?? 0) !== i) throw new Error(INVALID)
    for (const [key, values] of Object.entries(point.hourly)) {
      if (!HOURLY_UNITS[key] || values == null) continue
      if (!Array.isArray(values) || values.length !== hours) throw new Error(INVALID)
      // Open-Meteo reports "undefined" units for unavailable, all-null fields.
      const units = point.hourly_units?.[key]
      if (units && units !== HOURLY_UNITS[key] && values.some(Number.isFinite)) throw new Error(INVALID)
    }
    return point.hourly
  })
  const time = points[0].time
  if (!Array.isArray(time) || time.length !== hours) throw new Error(INVALID)
  const times = time.map((t: unknown, i) => {
    if (
      typeof t !== 'number' ||
      !Number.isSafeInteger(t) ||
      t <= 0 ||
      t > 8.64e12 ||
      t % 3600 !== 0 ||
      (i > 0 && t !== time[i - 1] + 3600)
    )
      throw new Error(INVALID)
    return t * 1000
  })
  for (const point of points) {
    const series = point.time
    if (!Array.isArray(series) || series.length !== times.length || series.some((t, i) => t !== time[i])) {
      throw new Error(INVALID)
    }
  }
  return { points, times }
}

function windComponents(speed: Float32Array, direction: Float32Array, pressure: Float32Array, level: number) {
  const u = new Float32Array(speed.length).fill(NaN)
  const v = new Float32Array(speed.length).fill(NaN)
  for (let i = 0; i < speed.length; i++) {
    if (level && !(pressure[i] >= level)) continue
    if (speed[i] === 0) {
      u[i] = v[i] = 0
    } else if (speed[i] > 0 && direction[i] >= 0 && direction[i] <= 360) {
      // Meteorological angle points FROM the source, clockwise from north.
      const angle = (direction[i] * Math.PI) / 180
      u[i] = -speed[i] * Math.sin(angle)
      v[i] = -speed[i] * Math.cos(angle)
    }
  }
  return { u, v }
}

export function parseLive(data: unknown, request: GridRequest): ForecastRun {
  const { indices, grid, model } = request
  const { points, times } = readSeries(data, indices.length, PAST_HOURS + request.hours)
  // Transpose each variable once, from provider time series into one
  // time-major buffer. Even 16-day runs then only need views per frame.
  const count = grid.width * grid.height
  const missing = new Float32Array(count).fill(NaN)
  const columns: Record<string, Float32Array> = {}
  for (const name of Object.keys(HOURLY_UNITS)) {
    const values = new Float32Array(count * times.length).fill(NaN)
    const scale = name === 'wind_gusts_10m' ? 3.6 : 1
    for (let i = 0; i < indices.length; i++) {
      const series = points[i][name]
      if (!Array.isArray(series)) continue
      for (let t = 0, n = indices[i]; t < times.length; t++, n += count) {
        const value: unknown = series[t]
        if (typeof value === 'number' && Number.isFinite(value)) values[n] = value * scale
      }
    }
    columns[name] = values
  }
  const levels = WIND_LEVELS.map((level) => {
    const id = levelName(level)
    const wind = windComponents(
      columns[`wind_speed_${id}`],
      columns[`wind_direction_${id}`],
      columns.surface_pressure,
      level === 'surface' ? 0 : level,
    )
    return { level, ...wind }
  })
  const slices = times.map((time, t): ForecastSlice => {
    const view = (values: Float32Array) => values.subarray(t * count, (t + 1) * count)
    const winds = {} as ForecastSlice['winds']
    for (const { level, u, v } of levels) winds[level] = { u: view(u), v: view(v) }
    return {
      time,
      winds,
      fields: {
        temperature: view(columns.temperature_2m),
        apparent: view(columns.apparent_temperature),
        humidity: view(columns.relative_humidity_2m),
        pressure: view(columns.pressure_msl),
        pressureAnomaly: missing,
        ivt: missing,
        gust: view(columns.wind_gusts_10m),
        cloud: view(columns.cloud_cover),
        precipitation: view(columns.precipitation),
        snow: view(columns.snowfall),
        rain: view(columns.rain),
        cape: view(columns.cape),
      },
      cloudLayers: {
        low: view(columns.cloud_cover_low),
        mid: view(columns.cloud_cover_mid),
        high: view(columns.cloud_cover_high),
      },
    }
  })

  // Providers can pad a nominal horizon with nulls as the model run ages.
  // Preserve partially available steps and all interior gaps in rolling totals.
  while (slices.length > PAST_HOURS) {
    const last = slices[slices.length - 1]
    if (
      Object.values(last.fields).some((field) => field.some(Number.isFinite)) ||
      WIND_LEVELS.some((level) => last.winds[level].u.some(Number.isFinite)) ||
      Object.values(last.cloudLayers).some((field) => field.some(Number.isFinite))
    )
      break
    slices.pop()
  }
  if (slices.length <= PAST_HOURS) throw new Error('No forecast values were available in this area.')
  const label = FORECAST_MODELS.find((item) => item.id === model)!.label
  const run = buildRun(
    {
      model,
      grid,
      stepHours: 1,
      attribution: `${label} · Weather data by Open-Meteo · CC BY 4.0`,
      sourceUrl: 'https://open-meteo.com/',
    },
    slices,
    PAST_HOURS - VISIBLE_HISTORY,
  )
  return { ...run, currentIndex: VISIBLE_HISTORY }
}
