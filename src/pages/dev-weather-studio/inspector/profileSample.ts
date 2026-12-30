import { matchesGfsAtmosphere } from '../forecast'
import { sampleField, sampleWind, windSpeedKmh } from '../forecast/sample'
import type { ForecastAtmosphere, ForecastAtmosphereLevel, ForecastRun } from '../forecast/types'
import type { WeatherPoint } from './locations'
import { windFrom } from './measurements'

/** One horizontal sample of each model pressure surface. A missing neighbour
 * leaves a gap. Never synthesize a level or use fields from a neighbouring time. */
export function airProfile(run: ForecastRun, point: WeatherPoint, index: number, direct?: ForecastAtmosphere | null) {
  if (run.times[index] == null) return null
  // A direct GFS column is a single optional snapshot, separate from the multi-hour map.
  const gfs = run.model === 'gfs_native'
  const air = gfs ? direct : run.atmosphere?.(index)
  if (!air || air.time !== run.times[index] || (gfs && !matchesGfsAtmosphere(run, index, air))) return null
  const { grid } = air
  const { lng, lat } = point
  const sample = (values: Float32Array) => sampleField(grid, values, lng, lat)
  const terrain = sample(air.terrain)
  const surfacePressure = sample(air.surfacePressure)
  function row(layer: ForecastAtmosphereLevel | ForecastAtmosphere) {
    const level: number | 'surface' = 'level' in layer ? layer.level : 'surface'
    const height = 'height' in layer ? sample(layer.height) : NaN
    const valid = level === 'surface' || (height > terrain && level < surfacePressure)
    const humidity = valid ? sample(layer.humidity) : NaN
    const vector = valid ? sampleWind({ grid, u: layer.u, v: layer.v }, lng, lat) : null
    return {
      level,
      mapLevel: gfs ? undefined : run.availableLevels.find((item) => item === level),
      height: valid ? height : NaN,
      humidity,
      wind: vector ? windSpeedKmh(vector.u, vector.v) : NaN,
      direction: vector ? windFrom(vector.u, vector.v) : NaN,
    }
  }
  const rows = [...air.levels].reverse().map(row)
  rows.push(row(air))
  if (!rows.some(({ wind, humidity }) => Number.isFinite(wind) || Number.isFinite(humidity))) return null
  return {
    rows,
    terrain,
    surfacePressure,
    time: air.time,
    issuedAt: air.issuedAt,
    provider: air.provider,
    sourceUrl: air.sourceUrl,
  }
}
