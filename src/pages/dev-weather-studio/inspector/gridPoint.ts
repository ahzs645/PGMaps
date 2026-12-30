import {
  FORECAST_FIELDS,
  isDirectModel,
  sampleField,
  type ForecastField,
  type ForecastFrame,
  type ForecastRun,
  type WindLevel,
} from '../forecast'
import { sampleWind, windSpeedKmh } from '../forecast/sample'
import type { WeatherPoint } from './locations'
import { windFrom, type PointHour, type PointSeries } from './measurements'

export const ECCC_LICENCE = 'https://eccc-msc.github.io/open-data/en/licence/'

function sample(frame: ForecastFrame, point: WeatherPoint, loaded: readonly ForecastField[]): PointHour {
  const value = (values: Float32Array) => sampleField(frame.grid, values, point.lng, point.lat)
  const hour = { time: frame.time, freezing: NaN } as PointHour
  for (const field of FORECAST_FIELDS) {
    if (field !== 'wind') hour[field] = loaded.includes(field) ? value(frame.fields[field]) : NaN
  }
  const wind = loaded.includes('wind') ? sampleWind(frame, point.lng, point.lat) : null
  hour.wind = wind ? windSpeedKmh(wind.u, wind.v) : NaN
  hour.direction = wind ? windFrom(wind.u, wind.v) : NaN
  return hour
}

export function gridSeries(
  run: ForecastRun,
  point: WeatherPoint,
  level: WindLevel,
  accumulationHours: number,
  field?: ForecastField | 'none',
): PointSeries | null {
  const { west, east, south, north } = run.grid
  if (!run.times.length || point.lng < west || point.lng > east || point.lat < south || point.lat > north) return null
  // Some direct grids load one level. The HRDPS replay has a limited set of map levels.
  // Suppress the old series, including its export, while the request changes.
  const native = isDirectModel(run.model) || run.model === 'hrdps_replay'
  if (native && !run.availableLevels.includes(level)) return null
  if (native && field && field !== 'none' && !run.availableFields.includes(field)) return null
  const frames = run.times.map((_, index) => run.frame(index, level, accumulationHours))
  if (native && frames.some((frame) => frame.level !== level)) return null
  const hours = frames.map((frame) => sample(frame, point, run.availableFields))
  if (!hours.some((hour) => FORECAST_FIELDS.some((field) => Number.isFinite(hour[field])))) return null
  return {
    model: run.model,
    source: run.attribution,
    sourceUrl: run.sourceUrl,
    kind: 'grid',
    hours,
    level: frames[0].level,
    accumulationHours: frames[0].accumulationHours,
  }
}

export function windProfile(run: ForecastRun, point: WeatherPoint, index: number) {
  return run.availableLevels
    .map((level) => {
      const { wind, direction } = sample(run.frame(index, level), point, ['wind'])
      return { level, wind, direction }
    })
    .reverse()
}
