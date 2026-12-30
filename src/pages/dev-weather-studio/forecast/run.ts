import { FORECAST_FIELDS, WIND_LEVELS, type ForecastFrame, type ForecastRun, type WindLevel } from './types'

interface Wind {
  u: Float32Array
  v: Float32Array
  speed?: Float32Array
}

/** In both providers' native time steps, before a user selects a level or interval. */
export interface ForecastSlice {
  time: number
  fields: Omit<ForecastFrame['fields'], 'wind'>
  winds: Record<WindLevel, Wind>
  /** When present, humidity must come from this level or be missing. */
  humidityByLevel?: Partial<Record<WindLevel, Float32Array>>
  cloudLayers: ForecastFrame['cloudLayers']
}

type Amounts = Pick<ForecastFrame['fields'], 'precipitation' | 'rain' | 'snow'>
type Metadata = Pick<ForecastRun, 'model' | 'grid' | 'stepHours' | 'attribution' | 'sourceUrl'> &
  Partial<Pick<ForecastRun, 'availableLevels' | 'availableFields' | 'currentIndex' | 'issuedAt'>>

function sumAmounts(slices: ForecastSlice[], index: number, count: number, missing: Float32Array): Amounts {
  // Never label part of a window as a full accumulation or treat no data as zero.
  if (index + 1 < count) return { precipitation: missing, rain: missing, snow: missing }
  function sum(field: keyof Amounts) {
    const values = new Float32Array(missing.length)
    for (let j = index + 1 - count; j <= index; j++) {
      const amounts = slices[j].fields[field]
      for (let i = 0; i < values.length; i++) values[i] += amounts[i]
    }
    return values
  }
  return { precipitation: sum('precipitation'), rain: sum('rain'), snow: sum('snow') }
}

/** Earlier slices can contribute to trailing accumulations without appearing in the forecast timeline. */
export function buildRun(meta: Metadata, slices: ForecastSlice[], first = 0): ForecastRun {
  const { grid, stepHours } = meta
  const visible = slices.slice(first)
  const times = visible.map((slice) => slice.time)
  const availableLevels =
    meta.availableLevels ??
    WIND_LEVELS.filter((level) => visible.some(({ winds }) => winds[level].u.some(Number.isFinite)))
  const availableFields =
    meta.availableFields ??
    FORECAST_FIELDS.filter((key) =>
      key === 'wind' ? availableLevels.length > 0 : visible.some(({ fields }) => fields[key].some(Number.isFinite)),
    )
  if (!times.length || !availableFields.length) throw new Error('No forecast values were available in this area.')

  // Scrubbing, particle animation and point charts reuse the same arrays. Changing
  // the wind altitude does not recompute or copy the precipitation accumulations.
  const missing = new Float32Array(grid.width * grid.height).fill(NaN)
  const hasAmounts = availableFields.some((key) => key === 'precipitation' || key === 'snow' || key === 'rain')
  const totals = new Map<string, Amounts>()
  const cache = new Map<string, ForecastFrame>()

  function frame(
    index: number,
    level: WindLevel = meta.availableLevels?.[0] ?? 'surface',
    hours = stepHours,
  ): ForecastFrame {
    const slice = visible[index]
    if (!slice) throw new RangeError('Forecast frame outside the available time range.')
    const count = Math.max(1, Math.round(hours / stepHours))
    const period = `${index}-${count}`
    const key = `${period}-${level}`
    const cached = cache.get(key)
    if (cached) return cached

    const { time, cloudLayers, winds, fields } = slice
    const wind = winds[level]
    wind.speed ??= wind.u.map((u, i) => Math.hypot(u, wind.v[i]) * 3.6)
    if (hasAmounts && count > 1 && !totals.has(period)) {
      totals.set(period, sumAmounts(slices, first + index, count, missing))
    }
    const result = {
      grid,
      time,
      level,
      cloudLayers,
      accumulationHours: count * stepHours,
      u: wind.u,
      v: wind.v,
      fields: {
        ...fields,
        ...totals.get(period),
        wind: wind.speed,
        ...(slice.humidityByLevel ? { humidity: slice.humidityByLevel[level] ?? missing } : {}),
        ...(meta.model === 'gfs_native' && !availableLevels.includes(level)
          ? { temperature: missing, humidity: missing }
          : {}),
      },
    }
    cache.set(key, result)
    return result
  }
  return { ...meta, times, availableFields, availableLevels, frame }
}
