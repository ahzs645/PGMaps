/**
 * Forecast rasters from MSC GeoMet (ECCC's WMS): which weather fields there are, which of ECCC's models
 * draws each, and the GeoMet layer, style, unit, default opacity and legend for every pair. Shared by the
 * web weather page and PGMaps Field (MapLibre Native draws the same `{bbox-epsg-3857}` GetMap template).
 *
 * Every layer name, style and time dimension here was read from GeoMet's own GetCapabilities on
 * 19 December 2026 (`CHECKED_ON`); `forecastLayers.test.ts` repeats them, and `docs/weather-forecast-layers.md`
 * lists what GeoMet does not have (no freezing level, no GFS, HRRR or ICON). Nothing is guessed: a field
 * a model does not have is left out, never filled from a neighbour.
 *
 * Pure: the capabilities document is read as text, and nothing reads the clock or the network.
 */
import { capabilitiesUrl, GEOMET_CREDIT, legendUrl, parseTimeDimension, tileTemplate } from './geomet'

export const CHECKED_ON = '2026-12-19'
export const FORECAST_CREDIT = GEOMET_CREDIT
export const FORECAST_LICENCE_URL = 'https://open.canada.ca/en/open-government-licence-canada'
export const FORECAST_TILE_SIZE = 512

export type ForecastModelKey = 'HRDPS' | 'RDPS' | 'GDPS' | 'RAQDPS' | 'RDWPS' | 'GDWPS' | 'CIOPS-West' | 'GIOPS'

export interface ForecastModel {
  key: ForecastModelKey
  /** Short name for a picker. */
  label: string
  /** What it is, its grid and how far it runs, for a picker's description. */
  description: string
  /** Kilometres between grid points. */
  gridKm: number
}

/** ECCC's models that GeoMet draws for the fields below, finest first. */
export const FORECAST_MODELS: Readonly<Record<ForecastModelKey, ForecastModel>> = {
  HRDPS: {
    key: 'HRDPS',
    label: 'HRDPS',
    description: 'High Resolution Deterministic Prediction System: 2.5 km over Canada, 48 h, runs every 6 h.',
    gridKm: 2.5,
  },
  RDPS: {
    key: 'RDPS',
    label: 'RDPS',
    description: 'Regional Deterministic Prediction System: 10 km over North America, 84 h, runs every 6 h.',
    gridKm: 10,
  },
  GDPS: {
    key: 'GDPS',
    label: 'GDPS',
    description: 'Global Deterministic Prediction System: 15 km worldwide, 10 days, runs every 12 h.',
    gridKm: 15,
  },
  RAQDPS: {
    key: 'RAQDPS',
    label: 'RAQDPS',
    description: 'Regional Air Quality Deterministic Prediction System: 10 km over North America, 72 h, every 12 h.',
    gridKm: 10,
  },
  RDWPS: {
    key: 'RDWPS',
    label: 'RDWPS',
    description: 'Regional Deterministic Wave Prediction System: 2.5 km off Canada’s coasts, 48 h, every 6 h.',
    gridKm: 2.5,
  },
  GDWPS: {
    key: 'GDWPS',
    label: 'GDWPS',
    description: 'Global Deterministic Wave Prediction System: 25 km worldwide, hourly to about 84 h, every 12 h.',
    gridKm: 25,
  },
  'CIOPS-West': {
    key: 'CIOPS-West',
    label: 'CIOPS-West',
    description: 'Coastal Ice Ocean Prediction System, West: 2 km off British Columbia, 48 h, every 6 h.',
    gridKm: 2,
  },
  GIOPS: {
    key: 'GIOPS',
    label: 'GIOPS',
    description: 'Global Ice Ocean Prediction System: worldwide, 3-hourly for 10 days, every 12 h.',
    gridKm: 25,
  },
}

export type ForecastLayerKey =
  | 'temperature'
  | 'windSpeed'
  | 'windArrows'
  | 'gusts'
  | 'snowLevel'
  | 'cloud'
  | 'precip24h'
  | 'precipTotal'
  | 'snowfall24h'
  | 'snowDepth'
  | 'pm25'
  | 'waves'
  | 'seaTemperature'

/** One field as one model draws it. */
export interface ForecastSource {
  /** GeoMet's layer name. */
  layer: string
  /** The GeoMet style it is drawn in (one the layer's capabilities list). */
  style: string
  /** GeoMet marks the layer experimental. */
  experimental?: boolean
}

export interface ForecastLayer {
  key: ForecastLayerKey
  label: string
  description: string
  /** The unit the legend reads in. */
  unit: string
  /** 0 to 1. */
  opacity: number
  /** Each model that draws it, in the order a picker offers them (the first is the default). */
  sources: Partial<Record<ForecastModelKey, ForecastSource>>
  /** A caveat a reader must see beside the legend (an approximation, an accumulation's window). */
  note?: string
}

const drawn = (layer: string, style: string): ForecastSource => ({ layer, style })
const experimental = (layer: string, style: string): ForecastSource => ({ layer, style, experimental: true })

/**
 * The forecast fields, in the order a picker lists them. Opacity is 100% except where a field covers the
 * ground it is read over (freezing level's stand-in, snow, PM2.5), at 80%.
 */
export const FORECAST_LAYERS: Readonly<Record<ForecastLayerKey, ForecastLayer>> = {
  temperature: {
    key: 'temperature',
    label: 'Temperature',
    description: 'Air temperature 2 m above the ground.',
    unit: '°C',
    opacity: 1,
    sources: {
      HRDPS: drawn('HRDPS.CONTINENTAL_TT', 'TEMPERATURE-LINEAR'),
      RDPS: drawn('RDPS_10km_AirTemp_2m', 'TEMPERATURE-LINEAR'),
      GDPS: drawn('GDPS_15km_AirTemp_2m', 'TEMPERATURE-LINEAR'),
    },
  },
  windSpeed: {
    key: 'windSpeed',
    label: 'Wind speed',
    description: 'Mean wind speed 10 m above the ground.',
    unit: 'km/h',
    opacity: 1,
    sources: {
      HRDPS: drawn('HRDPS.CONTINENTAL_WSPD', 'WINDSPEEDKMH-LINEAR'),
      RDPS: drawn('RDPS_10km_WindSpeed_10m', 'WINDSPEEDKMH-LINEAR'),
      GDPS: drawn('GDPS_15km_WindSpeed_10m', 'WINDSPEEDKMH-LINEAR'),
    },
  },
  windArrows: {
    key: 'windArrows',
    label: 'Wind direction',
    description: 'Arrows for the wind 10 m above the ground, pointing the way it blows, sized by speed.',
    unit: 'km/h',
    opacity: 1,
    sources: {
      HRDPS: drawn('HRDPS.CONTINENTAL_UU', 'WINDARROWKMH'),
      RDPS: drawn('RDPS_10km_Winds_10m', 'WINDARROWKMH'),
      GDPS: drawn('GDPS_15km_Winds_10m', 'WINDARROWKMH'),
    },
  },
  gusts: {
    key: 'gusts',
    label: 'Wind gusts',
    description: 'Estimated wind gust 10 m above the ground.',
    unit: 'km/h',
    opacity: 1,
    sources: {
      HRDPS: drawn('HRDPS.CONTINENTAL_WGE', 'GUST_MS2KMH-LINEAR'),
      RDPS: drawn('RDPS_10km_WindGust_10m', 'GUST_MS2KMH-LINEAR'),
      GDPS: drawn('GDPS_15km_WindGust_10m', 'GUST_MS2KMH-LINEAR'),
    },
  },
  snowLevel: {
    key: 'snowLevel',
    label: 'Snow level',
    description:
      'Height above sea level where precipitation turns to snow (WEonG). GeoMet has no freezing-level layer; the snow level is the closest it draws and usually lies a few hundred metres below the freezing level.',
    unit: 'm',
    opacity: 0.8,
    sources: {
      HRDPS: drawn('HRDPS-WEonG_2.5km_SnowLevelHeight', 'SnowHeight_Dis'),
      RDPS: experimental('RDPS-WEonG_10km_SnowLevelHeight', 'SnowHeight_Dis'),
      GDPS: experimental('GDPS-WEonG_15km_SnowLevelHeight', 'SnowHeight_Dis'),
    },
    note: 'Not the freezing level: GeoMet draws none. Drawn only where precipitation is forecast.',
  },
  cloud: {
    key: 'cloud',
    label: 'Cloud cover',
    description: 'Total cloud cover.',
    unit: '%',
    opacity: 1,
    sources: {
      HRDPS: drawn('HRDPS.CONTINENTAL_NT', 'CLOUD'),
      RDPS: drawn('RDPS_10km_TotalCloudCover', 'CLOUD'),
      GDPS: drawn('GDPS_15km_TotalCloudCover', 'CLOUD'),
    },
  },
  precip24h: {
    key: 'precip24h',
    label: 'Precipitation, 24 h',
    description: 'Rain and snow as water, in the 24 hours ending at the time shown.',
    unit: 'mm',
    opacity: 1,
    sources: {
      HRDPS: drawn('HRDPS.CONTINENTAL.DIAG_PR_PT24H', 'PRECIPMM-LINEAR'),
      RDPS: drawn('RDPS_10km_Precip-Accum24h', 'PRECIPMM-LINEAR'),
      GDPS: drawn('GDPS_15km_Precip-Accum24h', 'PRECIPMM-LINEAR'),
    },
    note: 'Starts 24 h into each run. GeoMet has no 48 h window: use the total since the run began.',
  },
  precipTotal: {
    key: 'precipTotal',
    label: 'Precipitation since the run began',
    description:
      'Rain and snow as water, from the start of the model run to the time shown: 48 h into a run, it is the 48 h total.',
    unit: 'mm',
    opacity: 1,
    sources: {
      HRDPS: drawn('HRDPS.CONTINENTAL_PR', 'PRECIPMM-LINEAR'),
      RDPS: drawn('RDPS_10km_Precip-Accum', 'PRECIPMM-LINEAR'),
      GDPS: drawn('GDPS_15km_Precip-Accum', 'PRECIPMM-LINEAR'),
    },
  },
  snowfall24h: {
    key: 'snowfall24h',
    label: 'Snowfall, 24 h',
    description:
      'Snow in the 24 hours ending at the time shown. GeoMet gives it as water (liquid equivalent); its legend reads it as snow at the usual 10 to 1.',
    unit: 'cm',
    opacity: 0.8,
    sources: {
      HRDPS: drawn('HRDPS.CONTINENTAL.DIAG_SN_PT24H', 'Snow-Accum_0to100cm_BlueRed'),
      RDPS: drawn('RDPS_10km_Snow-Accum24h', 'Snow-Accum_0to100cm_BlueRed'),
      GDPS: drawn('GDPS_15km_Snow-Accum24h', 'Snow-Accum_0to100cm_BlueRed'),
    },
    note: 'Starts 24 h into each run.',
  },
  snowDepth: {
    key: 'snowDepth',
    label: 'Snow depth',
    description: 'Depth of snow on the ground.',
    unit: 'cm',
    opacity: 0.8,
    sources: {
      HRDPS: drawn('HRDPS.CONTINENTAL_SD', 'SNOWDEPTH-LINEAR'),
      RDPS: drawn('RDPS_10km_SnowDepth', 'SNOWDEPTH-LINEAR'),
      GDPS: drawn('GDPS_15km_SnowDepth', 'SNOWDEPTH-LINEAR'),
    },
  },
  pm25: {
    key: 'pm25',
    label: 'Smoke and PM2.5',
    description: 'Fine particulate matter (PM2.5) at the surface, wildfire smoke included (RAQDPS with FireWork).',
    unit: 'µg/m³',
    opacity: 0.8,
    sources: { RAQDPS: drawn('RAQDPS.SFC_PM2.5', 'PM2.5_0to100ugm3_Dis') },
  },
  waves: {
    key: 'waves',
    label: 'Wave height',
    description: 'Significant height of wind waves and swell together.',
    unit: 'm',
    opacity: 1,
    sources: {
      RDWPS: drawn('RDWPS_2.5km_SignificantWaveHeight', 'MODELWAVEHEIGHT_OCEAN-LINEAR'),
      GDWPS: drawn('GDWPS_25km_HTSGW_PT1H', 'MODELWAVEHEIGHT_OCEAN-LINEAR'),
    },
  },
  seaTemperature: {
    key: 'seaTemperature',
    label: 'Sea surface temperature',
    description: 'Sea water temperature in the top half metre.',
    unit: '°C',
    opacity: 1,
    sources: {
      'CIOPS-West': drawn('CIOPS-West_2km_SeaWaterPotentialTemp_0.5m', 'SeaWaterPotentialTemp_Dis'),
      GIOPS: drawn('OCEAN.GIOPS.2D_TM2', 'SeaWaterPotentialTemp_Dis'),
    },
  },
}

export const FORECAST_LAYER_KEYS = Object.keys(FORECAST_LAYERS) as readonly ForecastLayerKey[]

export function isForecastLayerKey(value: unknown): value is ForecastLayerKey {
  return typeof value === 'string' && value in FORECAST_LAYERS
}

export function isForecastModelKey(value: unknown): value is ForecastModelKey {
  return typeof value === 'string' && value in FORECAST_MODELS
}

/** The models that draw a field, in the picker's order. */
export function modelsFor(layer: ForecastLayerKey): ForecastModelKey[] {
  return Object.keys(FORECAST_LAYERS[layer].sources) as ForecastModelKey[]
}

/** The model to draw a field with: the one asked for when it draws the field, else the field's first. */
export function modelFor(layer: ForecastLayerKey, wanted: ForecastModelKey | null | undefined): ForecastModelKey {
  const models = modelsFor(layer)
  return wanted && models.includes(wanted) ? wanted : models[0]
}

/** The GeoMet layer and style for a field and model, or null when that model does not draw it. */
export function forecastSource(layer: ForecastLayerKey, model: ForecastModelKey): ForecastSource | null {
  return FORECAST_LAYERS[layer].sources[model] ?? null
}

/** The one-layer GetCapabilities request that lists a source's times. */
export function forecastCapabilitiesUrl(source: ForecastSource): string {
  return capabilitiesUrl(source.layer)
}

/**
 * The GetMap tile template at a valid time of a run, for MapLibre (web or native) to fill `{bbox-epsg-3857}`.
 * The run (`DIM_REFERENCE_TIME`) pins every tile to the run the times and the label were read from; once GeoMet
 * publishes the next, an unpinned tile would come from it while the label still named the last, and the hours
 * the new run no longer has would draw nothing. Null `run` leaves GeoMet to draw its latest.
 */
export function forecastTileUrl(source: ForecastSource, time: string, run: string | null = null): string {
  return tileTemplate(source.layer, { style: source.style, time, referenceTime: run, size: FORECAST_TILE_SIZE })
}

/** GeoMet's legend image for a source, in its style. */
export function forecastLegendUrl(source: ForecastSource): string {
  return legendUrl(source.layer, source.style)
}

export interface ForecastTimes {
  /** Every valid time of the latest run, oldest first (ISO 8601, UTC). */
  times: string[]
  /** The run the times belong to: the layer's default `reference_time`, or null when not given. */
  run: string | null
}

/**
 * Reads a source's valid times and its latest run from a capabilities document. GeoMet lists the latest
 * run's valid times in `time` (a `start/end/step` range, or a comma list where the step changes, as the
 * GDPS's goes from hourly to 3-hourly) and the runs it keeps in `reference_time`, whose default is the
 * latest. Null when the document does not hold the layer.
 */
export function parseForecastTimes(capabilities: string, layer: string): ForecastTimes | null {
  const dimension = parseTimeDimension(capabilities, layer)
  if (!dimension) return null
  const at = capabilities.indexOf(`<Name>${layer}</Name>`)
  const rest = capabilities.slice(at)
  const end = rest.indexOf('</Layer>')
  const block = end < 0 ? rest : rest.slice(0, end)
  const reference = /<Dimension\s+name="reference_time"([^>]*)>([^<]*)<\/Dimension>/i.exec(block)
  const declared = reference ? /default="([^"]+)"/i.exec(reference[1])?.[1] : undefined
  const run = declared && !Number.isNaN(Date.parse(declared)) ? isoSeconds(Date.parse(declared)) : null
  return { times: dimension.times, run }
}

const isoSeconds = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z')

/** The valid time nearest `at` (ISO or ms), the earlier on a tie; null for no times. */
export function nearestValidTime(times: readonly string[], at: string | number): string | null {
  const target = typeof at === 'number' ? at : Date.parse(at)
  if (!times.length || !Number.isFinite(target)) return times[0] ?? null
  let best = times[0]
  let gap = Math.abs(Date.parse(best) - target)
  for (const time of times) {
    const distance = Math.abs(Date.parse(time) - target)
    if (distance < gap) {
      best = time
      gap = distance
    }
  }
  return best
}

/** Whole hours from the run to a valid time (`+18 h`), for a timeline's label; null without a run. */
export function leadHours(time: string, run: string | null): number | null {
  if (!run) return null
  const hours = (Date.parse(time) - Date.parse(run)) / 3_600_000
  return Number.isFinite(hours) ? Math.round(hours) : null
}

/** `HRDPS 18Z run, +6 h`, for a credit line or a timeline label. */
export function runLabel(model: ForecastModelKey, time: string | null, run: string | null): string {
  const name = FORECAST_MODELS[model].label
  if (!run) return name
  const hour = new Date(Date.parse(run)).getUTCHours().toString().padStart(2, '0')
  const lead = time ? leadHours(time, run) : null
  return `${name} ${hour}Z run${lead === null ? '' : `, ${lead >= 0 ? '+' : ''}${lead} h`}`
}

/** A forecast raster as asked for, and the key its hand-off swaps on. */
export interface ForecastRequest {
  layer: ForecastLayerKey
  model: ForecastModelKey
  time: string
  /** The run `time` was read from (`ForecastTimes.run`); null when GeoMet did not give one. */
  run: string | null
}

/** A new run is a new request, so the map hands over to its tiles as it does for a new hour. */
export const forecastRequestKey = (request: ForecastRequest) =>
  `${request.layer}|${request.model}|${request.time}|${request.run ?? 'latest'}`

/** The tile template for a request, or null when the model does not draw the field. */
export function forecastRequestTiles(request: ForecastRequest): string | null {
  const source = forecastSource(request.layer, request.model)
  return source ? forecastTileUrl(source, request.time, request.run) : null
}
