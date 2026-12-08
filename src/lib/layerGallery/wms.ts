/**
 * DataBC's openmaps WMS as the gallery reads it: tile, legend and identify requests, and their answers
 * read back. Read from a browser: GetMap, GetLegendGraphic (JSON) and GetFeatureInfo (JSON) all answer
 * cross-origin (checked 2026-12-07). DOM and network free (`fetch` stays with the caller).
 */
import type { IdentifyField, WmsAccess } from './types'
import { retryTileUrl } from './wmsRetry'

export const WMS_ENDPOINT = 'https://openmaps.gov.bc.ca/geo/pub/wms'

/** Each WMS tile is this many pixels square: a quarter of the requests 256 px tiles take, for the same picture. */
export const WMS_TILE_SIZE = 512

/** At most this many legend rows are listed; the rest are counted (BEC's colour style has 222). */
export const LEGEND_MAX_ROWS = 24

/** Identify reads at most this many features under a point, and shows each with its listed fields only. */
export const IDENTIFY_MAX_FEATURES = 5

const query = (params: Record<string, string>) =>
  Object.entries(params)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&')

/**
 * The tile template MapLibre fills in: a GetMap in Web Mercator for each tile's box. A layer that lists `retries` is
 * read through the retry protocol (`wmsRetry.ts`).
 */
export function wmsTileUrl(access: WmsAccess, style: string): string {
  const url = getMapTemplate(access, style)
  return access.retries ? retryTileUrl(url, access.retries) : url
}

function getMapTemplate(access: WmsAccess, style: string): string {
  return `${WMS_ENDPOINT}?${query({
    SERVICE: 'WMS',
    REQUEST: 'GetMap',
    VERSION: '1.1.1',
    LAYERS: `pub:${access.layer}`,
    STYLES: style,
    FORMAT: 'image/png',
    TRANSPARENT: 'true',
    SRS: 'EPSG:3857',
    WIDTH: String(WMS_TILE_SIZE),
    HEIGHT: String(WMS_TILE_SIZE),
  })}&BBOX={bbox-epsg-3857}`
}

/** The style's legend as JSON rules. An empty style is the layer's default. */
export function wmsLegendUrl(access: WmsAccess, style: string): string {
  return `${WMS_ENDPOINT}?${query({
    REQUEST: 'GetLegendGraphic',
    VERSION: '1.1.1',
    FORMAT: 'application/json',
    LAYER: `pub:${access.layer}`,
    ...(style ? { STYLE: style } : {}),
  })}`
}

const EARTH_RADIUS_M = 6378137
/** Map zoom 0 is 512 CSS pixels round the equator in MapLibre. */
const metresPerPixel = (zoom: number) => (2 * Math.PI * EARTH_RADIUS_M) / (512 * 2 ** zoom)

export function toWebMercator([lng, lat]: readonly [number, number]): [number, number] {
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat))
  return [
    (lng * Math.PI * EARTH_RADIUS_M) / 180,
    EARTH_RADIUS_M * Math.log(Math.tan(Math.PI / 4 + (clamped * Math.PI) / 360)),
  ]
}

/** The identify box is this many screen pixels square, centred on the point. */
const IDENTIFY_BOX_PX = 101

/**
 * What lies under a point, as the shown style draws it (a style that filters, such as *Active*, reads
 * only what it draws), asking for the listed fields only: geometry and every other attribute stay on
 * the server (1.3 MB became 327 bytes for one VRI stand).
 */
export function wmsIdentifyUrl(
  access: WmsAccess,
  style: string,
  point: readonly [number, number],
  zoom: number,
): string {
  const [x, y] = toWebMercator(point)
  const half = (IDENTIFY_BOX_PX / 2) * metresPerPixel(zoom)
  const centre = Math.floor(IDENTIFY_BOX_PX / 2)
  return `${WMS_ENDPOINT}?${query({
    SERVICE: 'WMS',
    REQUEST: 'GetFeatureInfo',
    VERSION: '1.1.1',
    LAYERS: `pub:${access.layer}`,
    QUERY_LAYERS: `pub:${access.layer}`,
    STYLES: style,
    SRS: 'EPSG:3857',
    BBOX: [x - half, y - half, x + half, y + half].map((v) => v.toFixed(2)).join(','),
    WIDTH: String(IDENTIFY_BOX_PX),
    HEIGHT: String(IDENTIFY_BOX_PX),
    X: String(centre),
    Y: String(centre),
    INFO_FORMAT: 'application/json',
    FEATURE_COUNT: String(IDENTIFY_MAX_FEATURES),
    PROPERTYNAME: access.identify.map((f) => f.field).join(','),
  })}`
}

export interface IdentifiedFeature {
  rows: { label: string; value: string }[]
}

const ISO_DATE = /^(\d{4}-\d{2}-\d{2})(T00:00:00(\.0+)?Z?|Z)?$/

/** A value as a person reads it: dates without a midnight time, numbers without float noise. */
export function formatValue(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)))
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  const date = ISO_DATE.exec(trimmed)
  return date ? date[1] : trimmed
}

/**
 * The features of a GetFeatureInfo answer, each as its listed fields in the listed order. A field the
 * answer carries but the layer does not list is dropped as it arrives, whatever the server sent.
 */
export function readIdentify(raw: unknown, fields: readonly IdentifyField[]): IdentifiedFeature[] {
  const features = (raw as { features?: unknown })?.features
  if (!Array.isArray(features)) throw Error('The service did not answer with features.')
  return features.slice(0, IDENTIFY_MAX_FEATURES).map((feature) => {
    const properties = ((feature as { properties?: unknown })?.properties ?? {}) as Record<string, unknown>
    return {
      rows: fields.flatMap(({ field, label }) => {
        const value = formatValue(properties[field])
        return value === null ? [] : [{ label, value }]
      }),
    }
  })
}

export type LegendSwatch =
  | { kind: 'area'; fill: string; stroke?: string; hatch?: boolean }
  | { kind: 'outline'; stroke: string }
  | { kind: 'line'; stroke: string; width: number }
  | { kind: 'point'; fill?: string; stroke?: string }
  | { kind: 'image'; url: string }

export interface LegendRow {
  label: string
  swatch: LegendSwatch
}

const colour = (value: unknown) => (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : undefined)

function swatchOf(symbolizer: Record<string, unknown>): LegendSwatch | null {
  const polygon = symbolizer.Polygon as Record<string, unknown> | undefined
  if (polygon) {
    const fill = colour(polygon.fill)
    const stroke = colour(polygon.stroke)
    const opacity = Number(polygon['fill-opacity'] ?? 1)
    if (fill && opacity > 0.05) return { kind: 'area', fill, ...(stroke ? { stroke } : {}) }
    const hatched = polygon['graphic-fill'] as { graphics?: { stroke?: unknown; fill?: unknown }[] } | undefined
    const hatchColour = colour(hatched?.graphics?.[0]?.stroke) ?? colour(hatched?.graphics?.[0]?.fill)
    if (hatchColour) return { kind: 'area', fill: hatchColour, ...(stroke ? { stroke } : {}), hatch: true }
    return stroke ? { kind: 'outline', stroke } : null
  }
  const line = symbolizer.Line as Record<string, unknown> | undefined
  if (line) {
    const stroke = colour(line.stroke)
    return stroke ? { kind: 'line', stroke, width: Math.min(4, Math.max(1, Number(line['stroke-width']) || 1)) } : null
  }
  const point = symbolizer.Point as Record<string, unknown> | undefined
  if (point) {
    const graphic = (point.graphics as Record<string, unknown>[] | undefined)?.[0] ?? {}
    const url = graphic['external-graphic-url'] ?? point.url
    if (typeof url === 'string' && url.startsWith('https://openmaps.gov.bc.ca/')) return { kind: 'image', url }
    const fill = colour(graphic.fill)
    const stroke = colour(graphic.stroke)
    return fill || stroke ? { kind: 'point', ...(fill ? { fill } : {}), ...(stroke ? { stroke } : {}) } : null
  }
  return null
}

/**
 * A JSON legend as rows: each rule's first drawn symbol under its title. Text-only rules (labels) are
 * left out; an untitled rule takes the layer's own name. At most `max` rows, the rest counted.
 */
export function readLegend(
  raw: unknown,
  fallbackLabel: string,
  max = LEGEND_MAX_ROWS,
): { rows: LegendRow[]; more: number } {
  const legend = (raw as { Legend?: { rules?: unknown[] }[] })?.Legend
  if (!Array.isArray(legend)) throw Error('The service did not answer with a legend.')
  const rows: LegendRow[] = []
  const seen = new Set<string>()
  for (const entry of legend)
    for (const rule of entry.rules ?? []) {
      const r = rule as { title?: unknown; name?: unknown; symbolizers?: Record<string, unknown>[] }
      const swatch = (r.symbolizers ?? []).map(swatchOf).find(Boolean)
      if (!swatch) continue
      const title =
        (typeof r.title === 'string' && r.title.trim()) || (typeof r.name === 'string' && r.name.trim()) || ''
      const label = title || fallbackLabel
      const key = `${label}\n${JSON.stringify(swatch)}`
      if (seen.has(key)) continue
      seen.add(key)
      rows.push({ label, swatch })
    }
  return { rows: rows.slice(0, max), more: Math.max(0, rows.length - max) }
}
