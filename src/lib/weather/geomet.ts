/**
 * MSC GeoMet (ECCC's WMS, https://geo.weather.gc.ca/geomet): the layers the weather page draws, the
 * times each one has, and the tile URL for a time. Checked against GeoMet-Weather 2.40.4 on
 * 14 December 2026. Data under the Open Government Licence – Canada; credit ECCC.
 *
 * DOM-free: the capabilities document is read as text.
 */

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

export interface TimeDimension {
  /** Every time the layer has, oldest first, as GeoMet writes them (ISO 8601, UTC). */
  times: string[]
  /** The time GeoMet draws when none is asked for: the latest. */
  latest: string | null
}

const ISO_DURATION = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/

/** An ISO 8601 duration of days, hours, minutes and seconds, in milliseconds; null for any other. */
export function durationMs(text: string): number | null {
  const match = ISO_DURATION.exec(text.trim())
  if (!match || text.trim() === 'P' || text.trim() === 'PT') return null
  const [days, hours, minutes, seconds] = match.slice(1).map((part) => Number(part ?? 0))
  const ms = (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000
  return ms > 0 ? ms : null
}

const isoMinute = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z')

/** At most this many times from one `start/end/step` range: a range of days at 10 minutes is cut to its end. */
export const MAX_TIMES = 500

/** The times in a WMS time dimension: a comma list of instants and `start/end/step` ranges. */
export function expandTimeDimension(text: string): string[] {
  const times: string[] = []
  for (const part of text
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)) {
    const pieces = part.split('/')
    if (pieces.length !== 3) {
      if (!Number.isNaN(Date.parse(part))) times.push(isoMinute(Date.parse(part)))
      continue
    }
    const start = Date.parse(pieces[0])
    const end = Date.parse(pieces[1])
    const step = durationMs(pieces[2])
    if (Number.isNaN(start) || Number.isNaN(end) || !step || end < start) continue
    const first = Math.max(start, end - (MAX_TIMES - 1) * step)
    // Counted back from the end, so a cut range keeps the latest times on the step.
    const offset = (end - first) % step
    for (let at = first + offset; at <= end; at += step) times.push(isoMinute(at))
  }
  return [...new Set(times)].sort()
}

/** Reads a layer's time dimension from a capabilities document (null when it has none). */
export function parseTimeDimension(capabilities: string, layer: string): TimeDimension | null {
  const at = capabilities.indexOf(`<Name>${layer}</Name>`)
  if (at < 0) return null
  const rest = capabilities.slice(at)
  const end = rest.indexOf('</Layer>')
  const block = end < 0 ? rest : rest.slice(0, end)
  const match = /<Dimension\s+name="time"([^>]*)>([^<]*)<\/Dimension>/i.exec(block)
  if (!match) return null
  const times = expandTimeDimension(match[2])
  const declared = /default="([^"]+)"/i.exec(match[1])?.[1]
  const latest = declared && !Number.isNaN(Date.parse(declared)) ? isoMinute(Date.parse(declared)) : null
  return { times, latest: latest ?? times.at(-1) ?? null }
}

/**
 * The layer's time to draw at `at`: the latest it has at or before it, or its oldest when `at` is
 * earlier still. GeoMet answers only times it has (`nearestValue="0"`), so a layer on a 10-minute
 * step drawn beside one on 6 minutes is asked for its own time.
 */
export function timeAtOrBefore(times: readonly string[], at: string): string | null {
  if (!times.length) return null
  const target = Date.parse(at)
  let chosen = times[0]
  for (const time of times) {
    if (Date.parse(time) <= target) chosen = time
    else break
  }
  return chosen
}

export interface TileOptions {
  time?: string | null
  style?: string
  /** A style of our own (SLD 1.0 XML); takes the place of `style`. */
  sld?: string
  /** Tile size in pixels (default 512: a quarter of the requests 256 would make). */
  size?: number
}

/** A GetMap tile template in Web Mercator, for MapLibre to fill `{bbox-epsg-3857}`. */
export function tileTemplate(layer: string, { time, style, sld, size = 512 }: TileOptions = {}): string {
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
  return `${GEOMET_WMS}?${params.join('&')}`
}

/** The legend GeoMet draws for a layer in a style. */
export function legendUrl(layer: string, style: string): string {
  const styleParam = style ? `&STYLE=${encodeURIComponent(style)}` : ''
  return `${GEOMET_WMS}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetLegendGraphic&SLD_VERSION=1.1.0&LAYER=${encodeURIComponent(layer)}${styleParam}&FORMAT=image/png&LANG=en`
}

const EARTH_HALF = 20037508.342789244

/** A Web Mercator tile's bounds as GeoMet's BBOX (`minx,miny,maxx,maxy`), for a protocol that fills it itself. */
export function tileBbox3857(z: number, x: number, y: number): string {
  const size = (2 * EARTH_HALF) / 2 ** z
  const minx = -EARTH_HALF + x * size
  const maxy = EARTH_HALF - y * size
  return [minx, maxy - size, minx + size, maxy].map((value) => value.toFixed(3)).join(',')
}
