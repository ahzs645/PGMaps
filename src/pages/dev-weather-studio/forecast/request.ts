import { forecastHours, type ForecastHorizon, type HorizonModel } from './horizons'
import { WIND_LEVELS, type ForecastBounds, type ForecastGrid, type ForecastModel, type WindLevel } from './types'

export type LiveModel = Exclude<ForecastModel, 'replay' | 'hrdps_replay' | 'gfs_native' | 'hrdps_native'>
export const PAST_HOURS = 47
// Share the previous day of model fields with recent radar, smoke and satellite
// frames. The earlier 23 hours still contribute to trailing precipitation totals.
export const VISIBLE_HISTORY = 24
export { FORECAST_HOURS } from './horizons'

export const levelName = (level: WindLevel) => (level === 'surface' ? '10m' : `${level}hPa`)

/** Request and validate the same fields. Keep units here in provider terms, before display conversion. */
export const HOURLY_UNITS: Record<string, string> = {
  temperature_2m: '°C',
  apparent_temperature: '°C',
  relative_humidity_2m: '%',
  pressure_msl: 'hPa',
  surface_pressure: 'hPa',
  cloud_cover: '%',
  cloud_cover_low: '%',
  cloud_cover_mid: '%',
  cloud_cover_high: '%',
  wind_gusts_10m: 'm/s',
  precipitation: 'mm',
  snowfall: 'cm',
  rain: 'mm',
  cape: 'J/kg',
}
for (const level of WIND_LEVELS) {
  HOURLY_UNITS[`wind_speed_${levelName(level)}`] = 'm/s'
  HOURLY_UNITS[`wind_direction_${levelName(level)}`] = '°'
}

/** Conservative weighted-call estimate from https://open-meteo.com/en/pricing.
 * A map uses one model. Include the hidden hours used for precipitation totals.
 * A shorter returned forecast does not reduce the requested time range. */
export function mapForecastCredits(model: HorizonModel, horizon?: ForecastHorizon, locations = 63): number {
  const hours = forecastHours(model, horizon)
  if (!hours) return 0
  const variables = Math.max(1, Object.keys(HOURLY_UNITS).length / 10)
  const duration = Math.max(1, (PAST_HOURS + hours) / (14 * 24))
  return Math.ceil(locations * variables * duration)
}

export interface GridRequest {
  /** Number of forecast slots requested, including the current UTC hour. */
  hours: number
  model: LiveModel
  grid: ForecastGrid
  /** Map response locations back to NW-first grid sample indices. */
  indices: number[]
  url: string
}

/**
 * A single out-of-domain coordinate makes the entire multi-location request fail.
 * Rotate to ECCC's native grids and omit points outside them, retaining the gaps
 * on our regular grid. Limits rounded inward to avoid ambiguous edge locations.
 * Grid definitions: https://github.com/open-meteo/open-meteo/blob/main/Sources/App/Gem/GemDomain.swift
 */
export function inDomain(model: LiveModel, lng: number, lat: number) {
  const hrdps = model === 'gem_hrdps_continental'
  if (!hrdps && model !== 'gem_regional') return true
  const rad = Math.PI / 180
  const pole = (hrdps ? 36.0885 : 31.7583) * rad
  const meridian = (lng + (hrdps ? 114.695 : 92.403)) * rad
  const y = Math.sin(lat * rad)
  const x = Math.cos(lat * rad) * Math.cos(meridian)
  const rotatedLng = Math.atan2(Math.cos(lat * rad) * Math.sin(meridian), x * Math.sin(pole) + y * Math.cos(pole)) / rad
  const rotatedLat = Math.asin(y * Math.sin(pole) - x * Math.cos(pole)) / rad
  return hrdps
    ? rotatedLng >= -14.8 && rotatedLng <= 42.28 && rotatedLat >= -12.28 && rotatedLat <= 16.68
    : rotatedLng >= -53.8 && rotatedLng <= 48.9 && rotatedLat >= -48.75 && rotatedLat <= 45.4
}

/** Keep the overlay on one side of the antimeridian and within Web Mercator latitudes. */
export function liveGrid(bounds: ForecastBounds): ForecastGrid {
  const offset = 360 * Math.floor(((bounds.west + bounds.east) / 2 + 180) / 360)
  const west = Math.max(-180, bounds.west - offset)
  const east = Math.min(180, bounds.east - offset)
  const north = Math.min(85, bounds.north)
  const south = Math.max(-85, bounds.south)
  if (!(east - west >= 0.001 && north - south >= 0.001)) {
    throw new Error('Select a wider map area within the supported latitude range (85° S to 85° N).')
  }
  return { west, east, north, south, width: 9, height: 7 }
}

/**
 * One batched request per explicit model, range or area change. Nearest cell selection
 * works over water, and elevation=nan suppresses point elevation downscaling.
 */
export function forecastRequest(model: LiveModel, bounds: ForecastBounds, horizon?: ForecastHorizon): GridRequest {
  const hours = forecastHours(model, horizon)
  const grid = liveGrid(bounds)
  const { width, height, west, east, north, south } = grid
  const latitudes: string[] = []
  const longitudes: string[] = []
  const indices: number[] = []
  for (let y = 0; y < height; y++) {
    const lat = north - ((north - south) * y) / (height - 1)
    for (let x = 0; x < width; x++) {
      const lng = west + ((east - west) * x) / (width - 1)
      if (!inDomain(model, lng, lat)) continue
      indices.push(y * width + x)
      latitudes.push(lat.toFixed(4))
      longitudes.push(lng.toFixed(4))
    }
  }
  // A single point or a row cannot produce a bilinearly sampled map.
  const present = new Set(indices)
  if (!indices.some((i) => i % width && present.has(i - 1) && present.has(i - width) && present.has(i - width - 1))) {
    throw new Error('This regional model does not cover enough of the map. Zoom in on Canada or choose a global model.')
  }
  const url =
    'https://api.open-meteo.com/v1/forecast?' +
    `latitude=${latitudes.join(',')}&longitude=${longitudes.join(',')}` +
    `&hourly=${Object.keys(HOURLY_UNITS).join(',')}&models=${model}&timeformat=unixtime&wind_speed_unit=ms` +
    `&cell_selection=nearest&forecast_hours=${hours}&past_hours=${PAST_HOURS}` +
    `&elevation=${Array(indices.length).fill('nan').join(',')}`
  return { model, grid, indices, hours, url }
}
