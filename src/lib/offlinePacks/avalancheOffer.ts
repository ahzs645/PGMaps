/**
 * Whether a download offers the avalanche snapshot: only where the chosen area overlaps an Avalanche Canada
 * forecast region that has a current forecast (its `validUntil` still ahead). There the option is shown and on
 * by default; elsewhere, or when the check cannot be made, it is hidden and left out. A person who turns it off
 * keeps it off for that download.
 *
 * The regions come from two public calls made when the options open: the areas (polygons) and the products
 * (each area's latest forecast with its `validUntil`), about 80 KB compressed between them.
 *
 * Pure: no DOM, React Native or network access. The caller passes `getJson`.
 */
import { AVALANCHE_CANADA_API, FORECAST_LANGUAGE, parseForecastAreas } from '@/lib/avalancheCanada/forecast'
import type { MapBounds } from '@/lib/mapApps/places'
import type { StreetPolygon } from '@/lib/fieldNotes/streetPolygon'
import { selectorShape } from './coverage'
import type { LngLat, PackRequest, PackSelector } from './model'

export const AVALANCHE_AREAS_URL = `${AVALANCHE_CANADA_API}/forecasts/${FORECAST_LANGUAGE}/areas`
export const AVALANCHE_PRODUCTS_URL = `${AVALANCHE_CANADA_API}/forecasts/${FORECAST_LANGUAGE}/products`
/** How long the check may take before the option is hidden. */
export const AVALANCHE_CHECK_TIMEOUT_MS = 8_000

type Position = readonly number[]
type Ring = readonly Position[]

export interface AvalancheRegion {
  id: string
  name: string
  /** The latest forecast's valid-until, or null when the area has no forecast. */
  validUntil: string | null
  bounds: MapBounds
  /** Each polygon's rings, outer first. */
  polygons: Ring[][]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

function polygonsOf(geometry: { type: string; coordinates?: unknown }): Ring[][] {
  if (geometry.type === 'Polygon') return [geometry.coordinates as Ring[]]
  if (geometry.type === 'MultiPolygon') return geometry.coordinates as Ring[][]
  return []
}

function ringsBounds(polygons: readonly (readonly Ring[])[]): MapBounds {
  let w = Infinity,
    s = Infinity,
    e = -Infinity,
    n = -Infinity
  for (const polygon of polygons)
    for (const [x, y] of polygon[0] ?? []) {
      if (x < w) w = x
      if (x > e) e = x
      if (y < s) s = y
      if (y > n) n = y
    }
  return [w, s, e, n]
}

/**
 * The regions from the areas and products payloads, joined on the area id. A product without a readable
 * `validUntil` counts as no forecast; an area with several products keeps the latest.
 */
export function readAvalancheRegions(areasPayload: unknown, productsPayload: unknown): AvalancheRegion[] {
  const products = new Map<string, { validUntil: string; name: string }>()
  for (const product of Array.isArray(productsPayload) ? productsPayload : []) {
    if (!isRecord(product) || !isRecord(product.area) || !isRecord(product.report)) continue
    const id = product.area.id
    const validUntil = product.report.validUntil
    if (typeof id !== 'string' || typeof validUntil !== 'string' || Number.isNaN(Date.parse(validUntil))) continue
    const title = typeof product.report.title === 'string' ? product.report.title : ''
    const known = products.get(id)
    if (!known || Date.parse(validUntil) > Date.parse(known.validUntil)) products.set(id, { validUntil, name: title })
  }
  return parseForecastAreas(areasPayload).map((area) => {
    const polygons = polygonsOf(area.geometry)
    const product = products.get(area.id)
    return {
      id: area.id,
      name: product?.name ?? '',
      validUntil: product?.validUntil ?? null,
      bounds: ringsBounds(polygons),
      polygons,
    }
  })
}

// ---------------------------------------------------------------------------------------------
// Overlap

const boundsOverlap = (a: MapBounds, b: MapBounds) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]

function inRing([x, y]: Position, ring: Ring): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Inside the outer ring and outside every hole. */
const inPolygon = (point: Position, polygon: readonly Ring[]) =>
  !!polygon[0] && inRing(point, polygon[0]) && !polygon.slice(1).some((hole) => inRing(point, hole))

const cross = (a: Position, b: Position, c: Position) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

function segmentsCross(a: Position, b: Position, c: Position, d: Position): boolean {
  const d1 = cross(c, d, a),
    d2 = cross(c, d, b),
    d3 = cross(a, b, c),
    d4 = cross(a, b, d)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

function ringsCross(a: Ring, b: Ring): boolean {
  for (let i = 1; i < a.length; i++)
    for (let j = 1; j < b.length; j++) if (segmentsCross(a[i - 1], a[i], b[j - 1], b[j])) return true
  return false
}

/** Whether two polygons share any area: a vertex of one inside the other, or two edges crossing. */
function polygonsOverlap(a: readonly Ring[], b: readonly Ring[]): boolean {
  if (!a[0]?.length || !b[0]?.length) return false
  if (a[0].some((p) => inPolygon(p, b)) || b[0].some((p) => inPolygon(p, a))) return true
  return a.some((ra) => b.some((rb) => ringsCross(ra, rb)))
}

/** Whether `shape` (a pack's area) overlaps the region. */
export function overlapsRegion(shape: StreetPolygon, shapeBounds: MapBounds, region: AvalancheRegion): boolean {
  if (!boundsOverlap(shapeBounds, region.bounds)) return false
  const shapes = polygonsOf(shape)
  return shapes.some((polygon) => region.polygons.some((other) => polygonsOverlap(polygon, other)))
}

/** Grid steps across the bounds the area and the region share. */
const REGION_POINT_GRID = 12

/**
 * A point inside both the pack's area and the region, or undefined when none is found (a sliver). The offer
 * and the download both use it, so a pack is offered a forecast only where its download can ask for one.
 */
export function regionPoint(shape: StreetPolygon, shapeBounds: MapBounds, region: AvalancheRegion): LngLat | undefined {
  if (!overlapsRegion(shape, shapeBounds, region)) return
  const shapes = polygonsOf(shape)
  const inBoth = (p: Position) =>
    shapes.some((polygon) => inPolygon(p, polygon)) && region.polygons.some((other) => inPolygon(p, other))
  // Grid points only, strictly inside the shared bounds: a vertex of either shape can sit on the other's edge.
  const [w, s, e, n] = [
    Math.max(shapeBounds[0], region.bounds[0]),
    Math.max(shapeBounds[1], region.bounds[1]),
    Math.min(shapeBounds[2], region.bounds[2]),
    Math.min(shapeBounds[3], region.bounds[3]),
  ]
  for (let i = 1; i < REGION_POINT_GRID; i++)
    for (let j = 1; j < REGION_POINT_GRID; j++) {
      const p: LngLat = [w + ((e - w) * i) / REGION_POINT_GRID, s + ((n - s) * j) / REGION_POINT_GRID]
      if (inBoth(p)) return p
    }
}

/** One point inside each region the selector overlaps (any forecast state), for the download's point reads. */
export function regionPoints(regions: readonly AvalancheRegion[], selector: PackSelector): LngLat[] {
  const { polygon, bounds } = selectorShape(selector)
  return regions.flatMap((r) => {
    const point = regionPoint(polygon, bounds, r)
    return point ? [point] : []
  })
}

// ---------------------------------------------------------------------------------------------
// The offer

export interface AvalancheOffer {
  /** The regions under the area that have a current forecast; the option is offered when there is one. */
  regions: { id: string; name: string; validUntil: string }[]
}

/** The current forecast regions the selector overlaps; empty where none has a forecast valid at `now`. */
export function avalancheOffer(regions: readonly AvalancheRegion[], selector: PackSelector, now: Date): AvalancheOffer {
  const { polygon, bounds } = selectorShape(selector)
  const t = now.getTime()
  return {
    regions: regions
      .filter((r) => r.validUntil !== null && Date.parse(r.validUntil) > t && !!regionPoint(polygon, bounds, r))
      .map((r) => ({ id: r.id, name: r.name, validUntil: r.validUntil! })),
  }
}

export const offersAvalanche = (offer: AvalancheOffer | null | undefined) => !!offer?.regions.length

/**
 * The request with the avalanche choice settled: left out where it is not offered (no current forecast under
 * the area, or the check failed), else the person's own choice, on when they have not made one.
 */
export function withAvalancheDefault<T extends PackRequest>(request: T, offer: AvalancheOffer | null | undefined): T {
  return { ...request, avalanche: offersAvalanche(offer) ? (request.avalanche ?? true) : false }
}

/**
 * Reads both payloads with one time limit. Null when either fails, times out or cannot be read: the caller
 * hides the option and says nothing.
 */
export async function loadAvalancheRegions(
  getJson: (url: string, signal: AbortSignal) => Promise<unknown>,
  signal?: AbortSignal,
  timeoutMs = AVALANCHE_CHECK_TIMEOUT_MS,
): Promise<AvalancheRegion[] | null> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  // Settles on time even when a reader ignores the signal.
  const stopped = new Promise<never>((_, reject) => {
    const stop = () => {
      controller.abort()
      reject(Error('Avalanche regions not read in time'))
    }
    timer = setTimeout(stop, timeoutMs)
    if (signal?.aborted) stop()
    signal?.addEventListener('abort', stop, { once: true })
  })
  stopped.catch(() => {})
  try {
    const [areas, products] = await Promise.race([
      Promise.all([
        getJson(AVALANCHE_AREAS_URL, controller.signal),
        getJson(AVALANCHE_PRODUCTS_URL, controller.signal),
      ]),
      stopped,
    ])
    return readAvalancheRegions(areas, products)
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
