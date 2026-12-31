/**
 * Reading historic air photo records for a place, live and on request:
 *
 * - the province's frames from DataBC's WFS (`AIMG_PHOTO_CENTROIDS_SP`, "Access Only": read live,
 *   never stored), every frame whose camera position lies within reach of the place, the reach being
 *   the half-diagonal of the widest frame the reader is asked for, so any frame up to that scale whose
 *   footprint could hold the place is read;
 * - New Graph Environment's stac-airphoto-bc catalogue (`https://images.a11s.one`, a STAC API sending
 *   `Access-Control-Allow-Origin: *`), whose items are frames fly placed on the map as Cloud Optimized
 *   GeoTIFFs in BC Albers, keyed by the same `AIRP_ID`. It covers only the watersheds New Graph has
 *   processed (in December 2026 the Bulkley and nearby, 1967–2019), not the whole province.
 *
 * DOM- and network-free: `fetch` is passed in.
 */
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { ringFilter, wfsRead, type Fetch } from '@/lib/forestry/wfsReads'
import { CENTROID_FIELDS, parseCentroids, type AirphotoFrame } from './frames'
import { NEGATIVE_INCHES } from './footprint'

export const CENTROIDS_LAYER = 'pub:WHSE_IMAGERY_AND_BASE_MAPS.AIMG_PHOTO_CENTROIDS_SP'
export const CENTROIDS_CREDIT = 'Air photo frames: Province of British Columbia, Airphoto Centroids (Access Only)'
/** Frames read for one place at most; the read says when DataBC holds more. */
export const MAX_FRAMES = 6000
/** The widest frame looked for by default: 1:40,000, about 9.1 km across. */
export const DEFAULT_MAX_SCALE = 40_000

/** Metres from a frame's camera position to its footprint's corner, for a film frame at this scale. */
export const reachForScale = (scale: number) => (Math.SQRT2 * NEGATIVE_INCHES * scale * 0.0254) / 2

export interface FramesRead {
  frames: AirphotoFrame[]
  truncated: boolean
  /** Metres from the place's edge within which frames were read. */
  reachM: number
}

/** A BC Albers box grown by `reach`, as a WGS84 ring (its corners projected: Albers boxes are not WGS84 boxes). */
function boxRing(minX: number, minY: number, maxX: number, maxY: number, reach: number): GeoJSON.Position[] {
  const [x0, y0, x1, y1] = [minX - reach, minY - reach, maxX + reach, maxY + reach]
  const steps = 4
  const ring: GeoJSON.Position[] = []
  const edge = (ax: number, ay: number, bx: number, by: number) => {
    for (let i = 0; i < steps; i++)
      ring.push(albersToLngLat(ax + ((bx - ax) * i) / steps, ay + ((by - ay) * i) / steps))
  }
  edge(x0, y0, x1, y0)
  edge(x1, y0, x1, y1)
  edge(x1, y1, x0, y1)
  edge(x0, y1, x0, y0)
  ring.push(ring[0])
  return ring
}

/** The catalogue's frames that could cover a point, or an area given as WGS84 rings. */
export async function readFrames({
  fetch,
  signal,
  points,
  maxScale = DEFAULT_MAX_SCALE,
  cap = MAX_FRAMES,
  onPage,
}: {
  fetch: Fetch
  signal?: AbortSignal
  /** The place: a crossing's point, or an area's outer ring vertices, WGS84. */
  points: readonly GeoJSON.Position[]
  maxScale?: number
  cap?: number
  onPage?: (count: number) => void
}): Promise<FramesRead> {
  if (!points.length) return { frames: [], truncated: false, reachM: 0 }
  const xy = points.map(([lon, lat]) => lngLatToAlbers(lon, lat))
  const xs = xy.map((p) => p[0])
  const ys = xy.map((p) => p[1])
  const reachM = Math.ceil(reachForScale(maxScale))
  const ring = boxRing(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), reachM)
  const { features, truncated } = await wfsRead({
    fetch,
    signal,
    layer: CENTROIDS_LAYER,
    filter: ringFilter('SHAPE', ring),
    propertyName: CENTROID_FIELDS.join(','),
    sortBy: 'AIRP_ID',
    cap,
    onPage,
  })
  return { frames: parseCentroids(features), truncated, reachM }
}

// ---- stac-airphoto-bc ----

export const STAC_API = 'https://images.a11s.one'
export const STAC_COLLECTION = 'stac-airphoto-bc'
export const STAC_CREDIT = 'Georeferenced thumbnails: New Graph Environment, stac-airphoto-bc (placed with fly)'
const MAX_STAC_ITEMS = 1000

export interface PlacedThumbnail {
  /** The frame's `AIRP_ID`. */
  frameId: number
  date: string
  /** The Cloud Optimized GeoTIFF: the thumbnail warped onto its footprint, BC Albers. */
  cogUrl: string
  /** Its corners, top-left, top-right, bottom-right, bottom-left, WGS84. */
  corners: [[number, number], [number, number], [number, number], [number, number]]
  /** The picture's ground pixel, metres. */
  pixelM: number
  rotation: number | null
  rotationSource: string | null
  itemUrl: string
}

/** One STAC item as a placed thumbnail; null when it lacks the projection fields or a COG on S3 or the API's host. */
export function parseStacItem(item: unknown): PlacedThumbnail | null {
  if (!item || typeof item !== 'object') return null
  const it = item as { id?: unknown; properties?: Record<string, unknown>; assets?: Record<string, { href?: unknown }> }
  const p = it.properties ?? {}
  const frameId = Number(it.id)
  const href = it.assets?.thumbnail?.href
  const transform = p['proj:transform']
  const shape = p['proj:shape']
  const date = typeof p.datetime === 'string' ? p.datetime.slice(0, 10) : ''
  if (!Number.isInteger(frameId) || typeof href !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  if (!/^https:\/\/(stac-airphoto-bc\.s3\.[a-z0-9-]+\.amazonaws\.com|images\.a11s\.one)\//.test(href)) return null
  if (p['proj:epsg'] !== 3005 || !Array.isArray(transform) || transform.length < 6) return null
  if (!Array.isArray(shape) || shape.length !== 2) return null
  const [a, b, c, d, e, f] = transform.map(Number)
  const [rows, cols] = shape.map(Number)
  if (![a, b, c, d, e, f, rows, cols].every(Number.isFinite) || rows <= 0 || cols <= 0) return null
  const at = (col: number, row: number) => albersToLngLat(c + a * col + b * row, f + d * col + e * row)
  return {
    frameId,
    date,
    cogUrl: href,
    corners: [at(0, 0), at(cols, 0), at(cols, rows), at(0, rows)],
    pixelM: Math.hypot(a, d),
    rotation: typeof p['airphoto:rotation'] === 'number' ? (p['airphoto:rotation'] as number) : null,
    rotationSource:
      typeof p['airphoto:rotation_source'] === 'string' ? (p['airphoto:rotation_source'] as string) : null,
    itemUrl: `${STAC_API}/collections/${STAC_COLLECTION}/items/${frameId}`,
  }
}

type JsonFetch = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{
  ok: boolean
  status: number
  json(): Promise<unknown>
}>

/** The catalogue's placed thumbnails whose footprint holds the point, paged by the API's `next` link. */
export async function readPlacedThumbnails({
  fetch,
  signal,
  lon,
  lat,
}: {
  fetch: JsonFetch
  signal?: AbortSignal
  lon: number
  lat: number
}): Promise<{ items: PlacedThumbnail[]; truncated: boolean }> {
  const items: PlacedThumbnail[] = []
  let body: string | undefined = JSON.stringify({
    collections: [STAC_COLLECTION],
    intersects: { type: 'Point', coordinates: [lon, lat] },
    limit: 200,
  })
  for (let page = 0; body && page < 10; page++) {
    const response = await fetch(`${STAC_API}/search`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      signal,
    })
    if (!response.ok) throw Error(`stac-airphoto-bc answered ${response.status}.`)
    const json = (await response.json()) as { features?: unknown[]; links?: { rel?: string; body?: unknown }[] }
    for (const f of json.features ?? []) {
      const placed = parseStacItem(f)
      if (placed) items.push(placed)
    }
    if (items.length >= MAX_STAC_ITEMS) return { items: items.slice(0, MAX_STAC_ITEMS), truncated: true }
    const next = json.links?.find((l) => l.rel === 'next')
    body = next?.body && typeof next.body === 'object' ? JSON.stringify(next.body) : undefined
  }
  return { items, truncated: false }
}
