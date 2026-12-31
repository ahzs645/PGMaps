/**
 * Everything LidarBC's tile index lists under an area (a block, a drawn shape): every product's tiles
 * with their outlines, read live from the index (its CORS is open). What the index lists is a footprint,
 * not coverage: a 1:20,000 DEM sheet can be no-data almost everywhere, as sheet 093i003 (NDMP
 * Floodplains 2019) is outside its south-west 1:2,500 square. `lidarBcAreaCoverage.ts` sets the
 * survey's own point-cloud tiles against each raster to say where elevations can be; see
 * `docs/research/bc-lidar-portal.md`, **Listed is not covered**.
 *
 * No DOM and no network: `fetch` is passed in, so the tests run anywhere.
 */
import { inLanes } from '../inLanes'
import {
  LIDAR_BC_PRODUCTS,
  LIDAR_BC_SERVICE,
  type LidarBcProduct,
  type LidarBcProductId,
  type LidarBcTile,
} from './bcLidarIndex'

// The global GeoJSON types: the road designer's standalone build lists no `geojson` package.
type Feature<G extends GeoJSON.Geometry | null = GeoJSON.Geometry, P = GeoJSON.GeoJsonProperties> = GeoJSON.Feature<
  G,
  P
>
type MultiPolygon = GeoJSON.MultiPolygon
type Polygon = GeoJSON.Polygon
type Position = GeoJSON.Position

export type AreaShape = Polygon | MultiPolygon
export type TileOutline = Feature<Polygon | MultiPolygon, LidarBcTile>

/** One page of tiles; the service allows 4,000 a request for these layers. */
export const AREA_PAGE = 2000
/** The most tiles read for one product under one area; past it the list says it was cut. */
export const AREA_MAX_TILES = 6000
/**
 * The most separate polygons an area may hold; each is one query per product. Read
 * `AREA_PART_LANES` at a time, 50 parts take about as long as 13 did one after another.
 */
export const AREA_MAX_PARTS = 50
/**
 * A product's parts read at once. The six products are read side by side too, so up to 24 queries
 * are in flight; the index answers over HTTP/2, one connection for all of them. One part at a time,
 * 25 blocks took about 4 s on the coverage page, each round waiting on the slowest product (a trace
 * of 11 December 2026); against the live index the same 25 took 4.6–4.9 s that way and 1.4–2.6 s
 * four at a time.
 */
export const AREA_PART_LANES = 4

/** The survey a tile belongs to: its acquisition year and project, as the index states them. */
export const surveyKey = (tile: Pick<LidarBcTile, 'year' | 'oper_name'>) =>
  `${Number(tile.year)}|${String(tile.oper_name ?? '').trim()}`

export function surveyParts(key: string) {
  const at = key.indexOf('|')
  return { year: Number(key.slice(0, at)), project: key.slice(at + 1) }
}

/** The outer rings of an area's polygons; holes only make the tile list smaller, so they are left out. */
export function areaParts(shape: AreaShape): Position[][] {
  return shape.type === 'Polygon' ? [shape.coordinates[0]] : shape.coordinates.map((polygon) => polygon[0])
}

/**
 * The convex hull of a ring, clockwise and closed, as ArcGIS reads an outer ring. A hull holds the
 * whole part, so the query lists every tile that touches it (and a few more, which the coverage
 * overlay measures as 0), while a long block outline stays a short request.
 */
export function hullRing(points: readonly Position[]): [number, number][] {
  const unique = [...new Map(points.map(([x, y]) => [`${x},${y}`, [x, y] as [number, number]])).values()].sort(
    (a, b) => a[0] - b[0] || a[1] - b[1],
  )
  if (unique.length < 3) throw Error('Each polygon of the area needs at least three corners.')
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: [number, number][]) => {
    const out: [number, number][] = []
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop()
      out.push(p)
    }
    out.pop()
    return out
  }
  // Counter-clockwise from the monotone chain, then reversed for ArcGIS.
  const ccw = [...half(unique), ...half([...unique].reverse())]
  if (ccw.length < 3) throw Error('A polygon of the area has no area.')
  const ring = ccw.reverse().map(([x, y]) => [Number(x.toFixed(6)), Number(y.toFixed(6))] as [number, number])
  return [...ring, ring[0]]
}

const SQL_TEXT = (text: string) => `'${text.replace(/'/g, "''")}'`

/** One page of a product's tiles that intersect `ring` (lon/lat, clockwise), as a form POST. */
export function areaTilesRequest(
  product: LidarBcProduct,
  ring: readonly [number, number][],
  offset = 0,
  where = '1=1',
) {
  const body = new URLSearchParams({
    where,
    geometry: JSON.stringify({ rings: [ring] }),
    geometryType: 'esriGeometryPolygon',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: product.outFields,
    returnGeometry: 'true',
    outSR: '4326',
    geometryPrecision: '7',
    orderByFields: 'OBJECTID',
    resultOffset: String(offset),
    resultRecordCount: String(AREA_PAGE),
    f: 'geojson',
  })
  return { url: `${LIDAR_BC_SERVICE}/${product.layer}/query`, body }
}

/** The polygon tiles of one page, and whether the service holds more past it. */
export function parseAreaTiles(json: unknown): { tiles: TileOutline[]; more: boolean } {
  const answer = json as {
    features?: Feature[]
    error?: { message?: string }
    exceededTransferLimit?: boolean
    properties?: { exceededTransferLimit?: boolean }
  }
  if (answer?.error) throw Error(`LidarBC index: ${answer.error.message ?? 'the query failed'}`)
  if (!Array.isArray(answer?.features)) throw Error('The LidarBC index returned no tile list.')
  const tiles = answer.features.filter(
    (f): f is TileOutline =>
      (f?.geometry?.type === 'Polygon' || f?.geometry?.type === 'MultiPolygon') &&
      Number.isFinite(Number((f.properties as LidarBcTile | null)?.OBJECTID)),
  )
  return { tiles, more: !!(answer.exceededTransferLimit || answer.properties?.exceededTransferLimit) }
}

async function post(
  fetcher: typeof fetch,
  { url, body }: { url: string; body: URLSearchParams },
  signal?: AbortSignal,
) {
  const response = await fetcher(url, {
    method: 'POST',
    body,
    signal,
    credentials: 'omit',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  })
  if (!response.ok) throw Error(`The LidarBC index did not answer (HTTP ${response.status}). Try again.`)
  return response.json() as Promise<unknown>
}

export interface ProductTiles {
  productId: LidarBcProductId
  tiles: TileOutline[]
  /** More than `AREA_MAX_TILES` were listed; the rest were not read. */
  truncated: boolean
}

interface PartPage {
  tiles: TileOutline[]
  more: boolean
}

/**
 * One part's pages, read until the service holds no more or the part alone lists `AREA_MAX_TILES`:
 * the whole area's list is cut no later than that, so no page past it is ever kept.
 */
async function readPartPages(
  product: LidarBcProduct,
  ring: readonly [number, number][],
  fetcher: typeof fetch,
  signal: AbortSignal | undefined,
  where: string,
): Promise<PartPage[]> {
  const pages: PartPage[] = []
  const ids = new Set<number>()
  for (let offset = 0; ; offset += AREA_PAGE) {
    const page = parseAreaTiles(await post(fetcher, areaTilesRequest(product, ring, offset, where), signal))
    pages.push(page)
    for (const tile of page.tiles) ids.add(Number(tile.properties.OBJECTID))
    if (ids.size >= AREA_MAX_TILES || !page.more || !page.tiles.length) return pages
  }
}

/**
 * Every tile of one product that touches any part of `shape`, each listed once. Parts are read
 * `AREA_PART_LANES` at a time, then joined in the parts' order, page by page, stopping at the page
 * where the list reaches `AREA_MAX_TILES`: the same tiles, and the same cut, as reading the parts one
 * after another.
 */
export async function readProductTiles(
  product: LidarBcProduct,
  shape: AreaShape,
  fetcher: typeof fetch,
  signal?: AbortSignal,
  where = '1=1',
): Promise<ProductTiles> {
  const parts = areaParts(shape)
  if (parts.length > AREA_MAX_PARTS) throw Error(`Choose an area of at most ${AREA_MAX_PARTS} polygons.`)
  const rings = parts.map(hullRing)
  const read = await inLanes(rings, AREA_PART_LANES, (ring) => readPartPages(product, ring, fetcher, signal, where))
  const byId = new Map<number, TileOutline>()
  let truncated = false
  joining: for (const pages of read)
    for (const page of pages) {
      for (const tile of page.tiles) byId.set(Number(tile.properties.OBJECTID), tile)
      if (byId.size >= AREA_MAX_TILES) {
        truncated = page.more || byId.size > AREA_MAX_TILES
        break joining
      }
    }
  const tiles = [...byId.values()].sort((a, b) => a.properties.OBJECTID - b.properties.OBJECTID)
  return { productId: product.id, tiles: tiles.slice(0, AREA_MAX_TILES), truncated }
}

/** How many point-cloud tiles one survey has anywhere in the index. */
export function surveyPointCloudCountRequest(key: string) {
  const { year, project } = surveyParts(key)
  const layer = LIDAR_BC_PRODUCTS.find((p) => p.id === 'pointcloud')!.layer
  const where =
    `year=${Math.trunc(year)} AND ` +
    (project ? `oper_name=${SQL_TEXT(project)}` : "(oper_name IS NULL OR oper_name='')")
  const body = new URLSearchParams({ where, returnCountOnly: 'true', f: 'json' })
  return { url: `${LIDAR_BC_SERVICE}/${layer}/query`, body }
}

export async function surveyPointCloudCount(key: string, fetcher: typeof fetch, signal?: AbortSignal) {
  const json = (await post(fetcher, surveyPointCloudCountRequest(key), signal)) as {
    count?: unknown
    error?: { message?: string }
  }
  if (json?.error) throw Error(`LidarBC index: ${json.error.message ?? 'the count failed'}`)
  if (typeof json?.count !== 'number') throw Error('The LidarBC index returned no count.')
  return json.count
}

export interface AreaIndex {
  products: ProductTiles[]
  /**
   * Surveys with rasters under the area and no point-cloud tile there, and whether the index lists
   * point-cloud tiles for them anywhere. Where it does, the survey's rasters are likely empty under
   * the area; where it does not, the index cannot tell.
   */
  pointCloudsElsewhere: Record<string, boolean>
}

/**
 * The index under an area: every product's tiles (or those of `productIds`, with point clouds), then,
 * for each survey with rasters there but no point-cloud tile, whether that survey published point
 * clouds at all.
 */
export async function readAreaIndex(
  shape: AreaShape,
  fetcher: typeof fetch,
  signal?: AbortSignal,
  /** Products to read; point clouds are always read, since they are the rasters' evidence. */
  productIds?: readonly LidarBcProductId[],
): Promise<AreaIndex> {
  const wanted = LIDAR_BC_PRODUCTS.filter((p) => !productIds || p.id === 'pointcloud' || productIds.includes(p.id))
  const products = await Promise.all(wanted.map((product) => readProductTiles(product, shape, fetcher, signal)))
  const withPointClouds = new Set(
    (products.find((p) => p.productId === 'pointcloud')?.tiles ?? []).map((t) => surveyKey(t.properties)),
  )
  const rasterSurveys = new Set(
    products.filter((p) => p.productId !== 'pointcloud').flatMap((p) => p.tiles.map((t) => surveyKey(t.properties))),
  )
  const unknown = [...rasterSurveys].filter((key) => !withPointClouds.has(key))
  const counts = await Promise.all(unknown.map((key) => surveyPointCloudCount(key, fetcher, signal)))
  return { products, pointCloudsElsewhere: Object.fromEntries(unknown.map((key, i) => [key, counts[i] > 0])) }
}

/**
 * For one picked raster tile, its survey's point-cloud tiles inside it, and, when there are none,
 * whether that survey has point clouds anywhere. The coverage overlay then says how much of the tile
 * can hold elevations.
 */
export async function readTileEvidence(
  tile: TileOutline,
  fetcher: typeof fetch,
  signal?: AbortSignal,
): Promise<{ pointClouds: TileOutline[]; pointCloudsElsewhere: boolean }> {
  const product = LIDAR_BC_PRODUCTS.find((p) => p.id === 'pointcloud')!
  const key = surveyKey(tile.properties)
  const { year, project } = surveyParts(key)
  const where =
    `year=${Math.trunc(year)} AND ` +
    (project ? `oper_name=${SQL_TEXT(project)}` : "(oper_name IS NULL OR oper_name='')")
  const { tiles } = await readProductTiles(product, tile.geometry, fetcher, signal, where)
  return {
    pointClouds: tiles,
    pointCloudsElsewhere: tiles.length > 0 || (await surveyPointCloudCount(key, fetcher, signal)) > 0,
  }
}
