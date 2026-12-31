/**
 * MSC GeoMet (ECCC's WMS, https://geo.weather.gc.ca/geomet): the layers the weather page draws, the
 * times each one has, and the tile URL for a time. Checked against GeoMet-Weather 2.40.4 on
 * 14 December 2026. Data under the Open Government Licence – Canada; credit ECCC.
 *
 * DOM-free: the capabilities document is read as text.
 */
import { tileBbox3857 as tileBboxOf } from '@pgmaps/geo-toolkit/map/tile-prefetch'

export const GEOMET_WMS = 'https://geo.weather.gc.ca/geomet'
export const GEOMET_CREDIT = 'Environment and Climate Change Canada (MSC GeoMet), Open Government Licence – Canada'

export type GeometLayerKey =
  | 'radarRain'
  | 'radarSnow'
  | 'radarCoverage'
  | 'lightning'
  | 'goesNaturalColour'
  | 'goesDayVisible'
  | 'goesNightIr'

export interface GeometLayer {
  key: GeometLayerKey
  /** GeoMet's layer name. */
  name: string
  label: string
  description: string
  /** The style GeoMet draws it in by default here; empty for the layer's own default. */
  style: string
  /** Units of the value, for a legend. */
  units?: string
  opacity: number
}

export const GEOMET_LAYERS: Record<GeometLayerKey, GeometLayer> = {
  radarRain: {
    key: 'radarRain',
    name: 'RADAR_1KM_RRAI',
    label: 'Radar: rain',
    description: 'North American radar composite at 1 km, as a rain rate (mm/h), every 6 minutes for the last 3 hours.',
    style: 'Radar-Rain_14colors',
    units: 'mm/h',
    opacity: 0.85,
  },
  radarSnow: {
    key: 'radarSnow',
    name: 'RADAR_1KM_RSNO',
    label: 'Radar: snow',
    description: 'The same composite as a snowfall rate (cm/h), every 6 minutes for the last 3 hours.',
    style: 'Radar-Snow_14colors',
    units: 'cm/h',
    opacity: 0.85,
  },
  radarCoverage: {
    key: 'radarCoverage',
    name: 'RADAR_COVERAGE_RRAI.INV',
    label: 'Outside radar range',
    description:
      'Shades the ground no radar reaches at that time, where a clear map means no data, not no precipitation.',
    style: '',
    opacity: 0.5,
  },
  lightning: {
    key: 'lightning',
    name: 'Lightning_2.5km_Density',
    label: 'Lightning density',
    description:
      'Lightning flash density on a 2.5 km grid from the Canadian Lightning Detection Network, every 10 minutes.',
    style: '',
    opacity: 0.9,
  },
  goesNaturalColour: {
    key: 'goesNaturalColour',
    name: 'GOES-West_1km_NaturalColor',
    label: 'Satellite: natural colour',
    description: 'GOES-West imagery at 1 km in natural colour (daylight), every 10 minutes.',
    style: '',
    opacity: 0.85,
  },
  goesDayVisible: {
    key: 'goesDayVisible',
    name: 'GOES-West_1km_DayVis',
    label: 'Satellite: visible',
    description: 'GOES-West visible imagery at 1 km (daylight), every 10 minutes.',
    style: '',
    opacity: 0.85,
  },
  goesNightIr: {
    key: 'goesNightIr',
    name: 'GOES-West_2km_NightIR',
    label: 'Satellite: infrared',
    description: 'GOES-West infrared at 2 km, day and night, every 10 minutes.',
    style: '',
    opacity: 0.6,
  },
}

/** The capabilities request for one layer: GeoMet answers it in about a second, against minutes for all. */
export function capabilitiesUrl(layer: string): string {
  return `${GEOMET_WMS}?service=WMS&version=1.3.0&request=GetCapabilities&layer=${encodeURIComponent(layer)}`
}

// The WMS time dimension reader is the toolkit's (`/map`, API.md **WMS time dimensions**).
export {
  durationMs,
  expandTimeDimension,
  MAX_TIMES,
  parseTimeDimension,
  timeAtOrBefore,
  type TimeDimension,
} from '@pgmaps/geo-toolkit/map/wms-time'

export interface TileOptions {
  time?: string | null
  /**
   * A model layer's run (`DIM_REFERENCE_TIME`), so every tile comes from the run its times were read from; without
   * it GeoMet draws its latest run. Radar has no runs and never sets it.
   */
  referenceTime?: string | null
  style?: string
  /** A style of our own (SLD 1.0 XML); takes the place of `style`. */
  sld?: string
  /** Tile size in pixels (default 512: a quarter of the requests 256 would make). */
  size?: number
}

/** A GetMap tile template in Web Mercator, for MapLibre to fill `{bbox-epsg-3857}`. */
export function tileTemplate(layer: string, { time, referenceTime, style, sld, size = 512 }: TileOptions = {}): string {
  const params = [
    'SERVICE=WMS',
    'VERSION=1.3.0',
    'REQUEST=GetMap',
    `LAYERS=${encodeURIComponent(layer)}`,
    sld ? `SLD_BODY=${encodeURIComponent(sld)}` : `STYLES=${encodeURIComponent(style ?? '')}`,
    'CRS=EPSG:3857',
    'BBOX={bbox-epsg-3857}',
    `WIDTH=${size}`,
    `HEIGHT=${size}`,
    'FORMAT=image/png',
    'TRANSPARENT=TRUE',
  ]
  if (time) params.push(`TIME=${encodeURIComponent(time)}`)
  if (referenceTime) params.push(`DIM_REFERENCE_TIME=${encodeURIComponent(referenceTime)}`)
  return `${GEOMET_WMS}?${params.join('&')}`
}

/** The legend GeoMet draws for a layer in a style. */
export function legendUrl(layer: string, style: string): string {
  const styleParam = style ? `&STYLE=${encodeURIComponent(style)}` : ''
  return `${GEOMET_WMS}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetLegendGraphic&SLD_VERSION=1.1.0&LAYER=${encodeURIComponent(layer)}${styleParam}&FORMAT=image/png&LANG=en`
}

/** A Web Mercator tile's bounds as GeoMet's BBOX (`minx,miny,maxx,maxy`), for a protocol that fills it itself. */
export const tileBbox3857 = (z: number, x: number, y: number) => tileBboxOf({ z, x, y })
