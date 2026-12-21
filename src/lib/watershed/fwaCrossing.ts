/**
 * What the Freshwater Atlas says at a crossing, from fwapg's functions on the public FWA API
 * (`fwaApi.ts`): the point placed on the stream (`fwa_indexpoint`), the whole watershed upstream of it
 * (`fwa_watershedatmeasure`: the FWA's fundamental watersheds above the point, the one the point falls
 * in cut at the point on a DEM), and the stream's gradient upstream (`fwa_slopealonginterval`, from
 * the FWA's own vertex elevations). Evidence beside the regional DEM's whole catchment
 * (`wholeCatchments.ts`): it never changes a culvert, a modelled flow or a class. Pure.
 */
import type { Coordinate } from './surfaceGrid'

/** The point placed on a stream: the stream's blue line and the route measure there. */
export interface FwaIndexedPoint {
  blueLineKey: number
  measureM: number
  distanceM: number
}

export interface FwaWatershed {
  areaHa: number
  /** How fwapg cut the watershed the point falls in: `DEM`, `CUT`, `KEEP`, `DROP` … as it reports. */
  refineMethod: string | null
  outline: GeoJSON.Polygon | GeoJSON.MultiPolygon
}

export interface FwaGradient {
  /** Rise over run over the first `intervalM` upstream of the point. */
  firstInterval: number | null
  /** Rise over run from the point to the last interval read (up to `distanceM`). */
  overReach: number | null
  /** The steepest interval read. */
  steepest: number | null
  /** How far upstream was read: shorter than asked near the stream's head. */
  readM: number
  intervalM: number
}

export const GRADIENT_INTERVAL_M = 100
export const GRADIENT_READ_M = 500

const finite = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function features(body: unknown): { properties?: Record<string, unknown>; geometry?: unknown }[] {
  const list = (body as { features?: unknown } | null)?.features
  if (!Array.isArray(list)) throw Error('The FWA API returned no feature list.')
  return list
}

/** `fwa_indexpoint`'s answer: the place on `blueLineKey` when given, else the nearest stream. */
export function parseIndexPoint(body: unknown, blueLineKey?: number | null): FwaIndexedPoint | null {
  const points = features(body)
    .map((f) => ({
      blueLineKey: finite(f.properties?.blue_line_key),
      measureM: finite(f.properties?.downstream_route_measure),
      distanceM: finite(f.properties?.distance_to_stream),
    }))
    .filter(
      (p): p is FwaIndexedPoint =>
        p.blueLineKey !== null &&
        p.measureM !== null &&
        p.distanceM !== null &&
        (blueLineKey == null || p.blueLineKey === blueLineKey),
    )
    .sort((a, b) => a.distanceM - b.distanceM)
  return points[0] ?? null
}

function polygonal(geometry: unknown): FwaWatershed['outline'] | null {
  const g = geometry as { type?: unknown; coordinates?: unknown } | null
  if ((g?.type === 'Polygon' || g?.type === 'MultiPolygon') && Array.isArray(g.coordinates))
    return g as FwaWatershed['outline']
  return null
}

/** `fwa_watershedatmeasure`'s answer, or null when it has none (a point off the network). */
export function parseWatershed(body: unknown): FwaWatershed | null {
  const f = features(body)[0]
  if (!f) return null
  const areaHa = finite(f.properties?.area_ha)
  const outline = polygonal(f.geometry)
  if (areaHa === null || areaHa <= 0 || !outline) throw Error('The FWA watershed came back without an area.')
  const method = f.properties?.refine_method
  return { areaHa, refineMethod: typeof method === 'string' && method ? method : null, outline }
}

/** `fwa_slopealonginterval`'s rows (a bare array), summarised. */
export function parseGradient(body: unknown, intervalM = GRADIENT_INTERVAL_M): FwaGradient {
  if (!Array.isArray(body)) throw Error('The FWA API returned no slope rows.')
  const rows = body
    .map((r: Record<string, unknown>) => ({
      down: finite(r.downstream_measure),
      up: finite(r.upstream_measure),
      downZ: finite(r.downstream_z),
      upZ: finite(r.upstream_z),
      gradient: finite(r.gradient),
    }))
    .filter((r) => r.down !== null && r.up !== null && r.up > r.down)
    .sort((a, b) => a.down! - b.down!)
  if (!rows.length) return { firstInterval: null, overReach: null, steepest: null, readM: 0, intervalM }
  const first = rows[0],
    last = rows[rows.length - 1]
  const readM = last.up! - first.down!
  const overReach = first.downZ !== null && last.upZ !== null && readM > 0 ? (last.upZ - first.downZ) / readM : null
  const gradients = rows.map((r) => r.gradient).filter((g) => g !== null)
  return {
    firstInterval: first.gradient,
    overReach,
    steepest: gradients.length ? Math.max(...gradients) : null,
    readM,
    intervalM,
  }
}

/** A gradient as a percent to one place: 0.0316 → "3.2 %". */
export const percentText = (g: number) => `${(g * 100).toFixed(1)} %`

/** An area in hectares below 1,000 ha, in km² from there. */
export function areaText(areaHa: number): string {
  if (areaHa < 10) return `${areaHa.toFixed(1)} ha`
  if (areaHa < 1000) return `${Math.round(areaHa)} ha`
  return `${(areaHa / 100).toFixed(areaHa < 10_000 ? 1 : 0)} km²`
}

/**
 * How two areas for one crossing compare, as the larger over the smaller; null when either is
 * missing. Used to flag a crossing where the FWA watershed and the regional DEM's catchment differ.
 */
export function areaRatio(a: number | null | undefined, b: number | null | undefined): number | null {
  if (!a || !b || a <= 0 || b <= 0) return null
  return Math.max(a, b) / Math.min(a, b)
}

/** The outline's vertex count, for the read's size budget. */
export function outlineVertices(outline: FwaWatershed['outline']): number {
  const rings: Coordinate[][] =
    outline.type === 'Polygon'
      ? (outline.coordinates as Coordinate[][])
      : (outline.coordinates as Coordinate[][][]).flat()
  return rings.reduce((n, r) => n + r.length, 0)
}
