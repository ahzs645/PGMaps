import { formatNumber } from '@/lib/format'

export const HOUR = 3_600_000
export const DAY = 24 * HOUR

export type Props = Record<string, unknown>
export type Shape =
  | GeoJSON.Point
  | GeoJSON.LineString
  | GeoJSON.MultiLineString
  | GeoJSON.Polygon
  | GeoJSON.MultiPolygon
export type Row = [label: string, value: string | number | null | undefined]

/** Only the paint and lookup fields go through MapLibre's worker, never the full bulletin. */
export interface HazardRecord {
  geometry: Shape
  title: string
  subtitle?: string
  rows: Row[]
  note?: string
  url?: string
  bulletinUrl?: string
  color: string
  radius?: number
  line?: 'dashed' | 'stationary'
  label?: string
  from?: number
  until?: number
  magnitude?: number
  depth?: number
  eventId?: string
  eventVersion?: number
  hasShakeMap?: boolean
  tornado?: boolean
  ensemble?: 'member' | 'control' | 'mean'
  /** PGMaps wave persistence example. */
  motionEstimate?: boolean
}

export interface HazardFeed {
  records: HazardRecord[]
  source: string
  asOf: number
  /** Set when coverage, region, or period differs from the catalog default. */
  note?: string
  /** If a sub-product failed, do not present a partial stream as complete. */
  partial?: boolean
  archive?: boolean
  /** Centre of the cyclone at the selected forecast step. */
  focus?: [longitude: number, latitude: number]
}

export const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

export function number(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (!text(value)) return undefined
  const n = Number(value)
  return Number.isFinite(n) ? n : undefined
}

export function timestamp(value: unknown): number | undefined {
  const ms = typeof value === 'number' ? value : Date.parse(text(value))
  return Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? ms : undefined
}

export function utc(value: number | undefined): string | undefined {
  return value === undefined ? undefined : new Date(value).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
}

export function quantity(value: unknown, unit: string, digits = 1): string | undefined {
  const n = number(value)
  return n === undefined ? undefined : `${formatNumber(n, { maximumFractionDigits: digits })} ${unit}`
}

export function officialLink(value: unknown, domain: string): string | undefined {
  try {
    const url = new URL(text(value))
    if (url.protocol === 'https:' && (url.hostname === domain || url.hostname.endsWith('.' + domain))) return url.href
  } catch {
    // The source catalog link remains available if a feature has no valid detail URL.
  }
}

export function latest(values: Array<number | undefined>, fallback: number) {
  return values.reduce<number>((max, value) => Math.max(max, value ?? 0), 0) || fallback
}

// A malformed polygon can interrupt tiling for the entire source. Validate
// nesting and coordinates before sending a collection to the MapLibre worker.
function position(coords: unknown) {
  return (
    Array.isArray(coords) &&
    Number.isFinite(coords[0]) &&
    Math.abs(coords[0]) <= 180 &&
    Number.isFinite(coords[1]) &&
    Math.abs(coords[1]) <= 90
  )
}

const line = (path: unknown) => Array.isArray(path) && path.length > 1 && path.every(position)
const polygon = (rings: unknown) =>
  Array.isArray(rings) && rings.length > 0 && rings.every((ring) => line(ring) && ring.length >= 4)

/** Reject malformed providers and remote HTML error pages rather than reporting no hazards. */
export function features(value: unknown): GeoJSON.Feature<Shape, Props>[] {
  const items = (value as { features?: unknown })?.features
  if (!Array.isArray(items)) throw new Error('Missing features')
  return items.filter((feature) => {
    const g = feature?.geometry
    if (!g || !feature.properties || !Array.isArray(g.coordinates) || g.coordinates.length === 0) return false
    if (g.type === 'Point') return position(g.coordinates)
    if (g.type === 'LineString') return line(g.coordinates)
    if (g.type === 'MultiLineString') return g.coordinates.every(line)
    if (g.type === 'Polygon') return polygon(g.coordinates)
    return g.type === 'MultiPolygon' && g.coordinates.every(polygon)
  })
}
