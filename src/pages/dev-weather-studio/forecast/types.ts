import interior from './interior.json'

export const FORECAST_MODELS = [
  { id: 'replay', label: 'Pacific cyclone', description: 'NOAA GFS • 19 November 2024, 00 UTC • 0.5° archive' },
  {
    id: 'hrdps_replay',
    label: 'Prince George HRDPS',
    description: 'ECCC • 29 December 2026, 00 UTC • 2.5 km archive with 14 pressure levels',
  },
  { id: 'best_match', label: 'Best match', description: 'Open-Meteo’s local blend of available models' },
  { id: 'gem_seamless', label: 'GEM seamless', description: 'ECCC • combines HRDPS, RDPS and GDPS' },
  { id: 'gem_hrdps_continental', label: 'HRDPS', description: 'ECCC • high-resolution regional forecast for Canada' },
  {
    id: 'hrdps_native',
    label: 'HRDPS 2.5 km',
    description: 'ECCC • Canadian 10 m wind and sea-level pressure from GRIB2',
  },
  { id: 'gem_regional', label: 'RDPS', description: 'ECCC • regional forecast for North America' },
  { id: 'gem_global', label: 'GDPS', description: 'ECCC • global forecast' },
  { id: 'gfs_global', label: 'GFS', description: 'NOAA • global forecast' },
  { id: 'gfs_native', label: 'GFS 0.5°', description: 'NOAA • direct wind, pressure, temperature and humidity grids' },
  { id: 'icon_global', label: 'ICON', description: 'DWD • global forecast' },
  { id: 'ecmwf_ifs025', label: 'ECMWF IFS', description: 'ECMWF • global physical forecast' },
  { id: 'ecmwf_aifs025_single', label: 'ECMWF AIFS', description: 'ECMWF • global machine-learning forecast' },
] as const

export type ForecastModel = (typeof FORECAST_MODELS)[number]['id']

export function isReplayModel(model: unknown): model is 'replay' | 'hrdps_replay' {
  return model === 'replay' || model === 'hrdps_replay'
}

export function isDirectModel(model: unknown): model is 'gfs_native' | 'hrdps_native' {
  return model === 'gfs_native' || model === 'hrdps_native'
}

export const WIND_LEVELS = ['surface', 925, 850, 700, 500, 300, 250, 200] as const
/** 'surface' means 10 m above ground. Pressure levels are hPa. */
export type WindLevel = (typeof WIND_LEVELS)[number]

export const FORECAST_FIELDS = [
  'temperature',
  'apparent',
  'humidity',
  'pressure',
  'pressureAnomaly',
  'ivt',
  'cloud',
  'wind',
  'gust',
  'precipitation',
  'rain',
  'snow',
  'cape',
] as const
export type ForecastField = (typeof FORECAST_FIELDS)[number]
export const INTERIOR_FIELDS: readonly ForecastField[] = ['wind', 'humidity', 'temperature', 'pressure']
export const NATIVE_FIELDS = ['temperature', 'humidity'] as const
export type NativeField = (typeof NATIVE_FIELDS)[number]

export interface ForecastBounds {
  west: number
  south: number
  east: number
  north: number
}

export const REPLAY_BOUNDS: ForecastBounds = { west: -160, south: 34, east: -100, north: 68 }

export const BC_REPLAY_BOUNDS: ForecastBounds = { west: -140, south: 45, east: -109, north: 61 }
export const BC_REPLAY_TIME = Date.UTC(2026, 11, 29, 19)
export const INTERIOR_BOUNDS: ForecastBounds = {
  west: interior.grid.west,
  east: interior.grid.east,
  north: interior.grid.north,
  south: interior.grid.south,
}
export const INTERIOR_LEVELS = interior.levels
export const INTERIOR_TIMES = interior.times
// At 925 hPa there is no complete bilinear cell in two of the three
// steps. Preserve the sparse valley samples in the 3D profile only.
export const INTERIOR_WIND_LEVELS = WIND_LEVELS.filter(
  (level) => level === 'surface' || (level !== 925 && INTERIOR_LEVELS.includes(level)),
)
export const GFS_SOURCE = 'https://registry.opendata.aws/noaa-gfs-bdp-pds/'
export const ERA5_SOURCE = 'https://weatherbench2.readthedocs.io/en/latest/data-guide.html#era5-climatology'
export const IVT_UNIT = 'kg/(m·s)'

/** Regular lon/lat grid. Bounds are sample locations at the four corners, not cell edges. */
export interface ForecastGrid extends ForecastBounds {
  width: number
  height: number
}

/** One pressure surface. The level is hPa, height is geopotential metres,
 * humidity is relative humidity in percent, and u/v are east/north in m/s.
 * Below-ground or unsupported samples are NaN. */
export interface ForecastAtmosphereLevel {
  level: number
  height: Float32Array
  humidity: Float32Array
  u: Float32Array
  v: Float32Array
}

/** Native atmospheric fields on the same north-first grid as the map.
 * Time and initialization are UTC milliseconds. Terrain is metres ASL,
 * surfacePressure and mean sea-level pressure are hPa. Temperature (°C)
 * and humidity (%) are at 2 m, east/north u and v (m/s) at 10 m. */
export interface ForecastAtmosphere {
  grid: ForecastGrid
  time: number
  issuedAt: number
  provider: string
  sourceUrl: string
  terrain: Float32Array
  surfacePressure: Float32Array
  temperature: Float32Array
  humidity: Float32Array
  pressure: Float32Array
  u: Float32Array
  v: Float32Array
  /** Highest pressure first. */
  levels: ForecastAtmosphereLevel[]
}

/** All arrays run west to east, starting with the northern row. Missing values are NaN. */
export interface ForecastFrame {
  /** Valid time, UTC milliseconds. */
  time: number
  grid: ForecastGrid
  level: WindLevel
  /** East and north components in m/s, at the chosen level. */
  u: Float32Array
  v: Float32Array
  /** Trailing duration ending at time, for precipitation and its rain and snow components. */
  accumulationHours: number
  /** °C, %, hPa at sea level, hPa departure from the ERA5 climatology (Pacific replay only),
   * kg/(m·s) integrated water vapour transport (Pacific replay only),
   * % total cloud, km/h wind and gusts, mm precip/rain, cm snow and J/kg CAPE.
   * Wind speed and U, V follow the level. Direct GFS temperature and humidity
   * also follow the level (2 m at the surface). In the HRDPS replay only
   * humidity follows the wind level and temperature stays at 2 m. Gust is the surface gust. */
  fields: Record<ForecastField, Float32Array>
  cloudLayers: { low: Float32Array; mid: Float32Array; high: Float32Array }
}

export interface ForecastRun {
  model: ForecastModel
  grid: ForecastGrid
  /** UTC model initialization, when a native product declares it. */
  issuedAt?: number
  /** Valid times in ascending UTC milliseconds. */
  times: number[]
  /** Frame nearest the request time, or the capture time for an archived request. */
  currentIndex?: number
  stepHours: number
  attribution: string
  sourceUrl: string
  availableFields: ForecastField[]
  availableLevels: WindLevel[]
  /** Full atmospheric profiles for the requested valid time, when available. */
  atmosphere?: (index: number) => ForecastAtmosphere
  /** Returns cached data. Treat arrays as immutable. */
  frame: (index: number, level?: WindLevel, accumulationHours?: number) => ForecastFrame
}

/** Direct NOAA loads one level per request. Other models return all their available levels together. */
export function supportedWindLevels(run: ForecastRun | null | undefined, model = run?.model): readonly WindLevel[] {
  if (model === 'hrdps_native') return ['surface']
  if (model === 'hrdps_replay') return INTERIOR_WIND_LEVELS
  return !run || run.model === 'gfs_native' ? WIND_LEVELS : run.availableLevels
}

/** Use in controls only. Renderers must check run.availableFields for loaded data. */
export function supportsField(run: ForecastRun | null | undefined, field: ForecastField, model = run?.model): boolean {
  if ((field === 'pressureAnomaly' || field === 'ivt') && model !== 'replay') return false
  if (model === 'hrdps_native') return field === 'wind' || field === 'pressure'
  if (model === 'hrdps_replay') return INTERIOR_FIELDS.includes(field)
  if (model === 'gfs_native')
    return field === 'wind' || field === 'pressure' || NATIVE_FIELDS.some((key) => key === field)
  return !run || run.availableFields.includes(field)
}
