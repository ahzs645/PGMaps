import type { ForecastModel } from './types'

export type ForecastHorizon = '48h' | '7d' | 'max'
export type HorizonModel = ForecastModel | 'gfs_seamless' | 'icon_seamless'

/**
 * Nominal hourly request limits for Open-Meteo. A model run starts before
 * the request hour, so the provider can return a shorter usable forecast.
 * Coarser source steps are interpolated to hourly values by Open-Meteo.
 * https://open-meteo.com/en/docs
 * https://open-meteo.com/en/docs/gem-api
 */
const LIMITS: Record<HorizonModel, number> = {
  best_match: 384,
  gem_seamless: 240,
  gem_global: 240,
  gem_regional: 84,
  gem_hrdps_continental: 48,
  gfs_global: 384,
  gfs_seamless: 384,
  icon_global: 180,
  icon_seamless: 180,
  ecmwf_ifs025: 360,
  ecmwf_aifs025_single: 360,
  // Direct GRIB products and local replays have their own time axes.
  gfs_native: 0,
  hrdps_native: 0,
  hrdps_replay: 0,
  replay: 0,
}

export const FORECAST_HOURS = 48

export function forecastHours(model: HorizonModel, horizon: ForecastHorizon = '48h'): number {
  const limit = LIMITS[model]
  if (horizon === 'max') return limit
  return Math.min(limit, horizon === '7d' ? 168 : FORECAST_HOURS)
}

/** Hide the map selector when there is no longer forecast to request. */
export function horizonOptions(model: HorizonModel): { value: ForecastHorizon; label: string }[] {
  const limit = LIMITS[model]
  if (limit <= FORECAST_HOURS) return []
  const options: { value: ForecastHorizon; label: string }[] = [{ value: '48h', label: '48 h' }]
  if (limit > 168) options.push({ value: '7d', label: '7 days' })
  options.push({ value: 'max', label: 'Max · ' + limit / 24 + ' days' })
  return options
}
