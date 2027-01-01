/**
 * BC's LiDAR files as New Graph Environment's STAC catalogues list them at https://images.a11s.one
 * (`stac-elevation-bc`, `stac-pointcloud-bc`, `stac-imagery-uav-bc`; MIT code, records CC BY 4.0,
 * refreshed monthly from the province's object store). It is a second index beside LidarBC's own tile
 * index (`bcLidarIndex.ts`), which PGMaps keeps for coverage, counts and the year map. What only the
 * catalogue gives, per file: its exact size (`file:size`), a point cloud's point count, the share of a
 * DEM holding data (`valid_percent`) with a footprint drawn round the data rather than the grid cell,
 * whether a DSM was published with the DEM, the province's 2 m Albers DEM mosaic, and, for some
 * deliveries, NRCan CanElevation's cloud-optimised copy (COPC) of the point cloud, which a browser can
 * stream: its bucket sends CORS headers and answers byte ranges, where the province's object store
 * does neither (`docs/research/bc-lidar-portal.md`). The API itself sends `Access-Control-Allow-Origin: *`.
 *
 * Checked from a browser's point of view on 2026-12-20 (`docs/research/ng-stac.md`). DOM- and
 * network-free: `fetch` is passed in.
 */
import type { Geometry } from 'geojson'
import { searchStac, type StacBbox, type StacFetch, type StacItem } from '@/lib/stac/search'

export const LIDAR_STAC_API = 'https://images.a11s.one'
export const LIDAR_STAC_ELEVATION = 'stac-elevation-bc'
export const LIDAR_STAC_POINTCLOUD = 'stac-pointcloud-bc'
export const LIDAR_STAC_UAV = 'stac-imagery-uav-bc'
export const LIDAR_STAC_CREDIT =
  'Catalogue: New Graph Environment (CC BY 4.0) · LiDAR: LidarBC (Open Government Licence – BC) · COPC: NRCan CanElevation (OGL – Canada)'
export const UAV_CREDIT = 'UAV imagery: New Graph Environment, stac_uav_bc (CC BY 4.0)'
/** The widest area searched at once, degrees each way: a block and its surroundings, a few hundred tiles. */
export const CATALOGUE_MAX_SPAN_DEG = 0.25
/** Items read per collection at most; a search that reaches it says the list is cut. */
export const CATALOGUE_MAX_ITEMS = 2_000
/** Items a page (the API answers up to 1,000; 500 keeps a page under ~1 MB). */
export const CATALOGUE_PAGE = 500
/** A DEM with less than this share of valid cells is flagged as partly empty. */
export const PARTIAL_VALID_PERCENT = 95

/** When a file was flown, as precisely as its records say. */
export interface FlightDate {
  /** The delivery's year; null for the Albers mosaic, whose date nobody recorded. */
  year: number | null
  /** ISO dates from the file name (`…_20240713_20240714.laz`); absent when only a year is known. */
  from?: string
  to?: string
}

export interface ElevationTile {
  id: string
  /** `093/093g/2024`, the object-store folder the file came from; `albers 2 m` for the provincial mosaic. */
  delivery: string
  /** BCGS map tile from the file name (`093g097_3_2_2`), when it has one. */
  maptile: string | null
  date: FlightDate
  epsg: number | null
  /** Ground cell, metres. */
  cellM: number | null
  dem: { href: string; bytes: number | null }
  /** The DSM published with this DEM; its own coverage is not measured by the catalogue. */
  dsm: { href: string } | null
  /** Share of the DEM's cells holding elevations, percent. */
  validPercent: number | null
  bbox: StacBbox | null
  /** The part of the tile that holds data, degrees. */
  footprint: Geometry | null
}

export interface PointCloudTile {
  id: string
  delivery: string
  maptile: string | null
  date: FlightDate
  epsg: number | null
  laz: { href: string; bytes: number | null }
  /** NRCan's COPC of the same file, checked by the catalogue to hold the same points. Streamable. */
  copc: { href: string; bytes: number | null } | null
  points: number | null
  lasVersion: string | null
  pointFormat: number | null
  bbox: StacBbox | null
  footprint: Geometry | null
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const text = (value: unknown) => (typeof value === 'string' && value ? value : null)
const https = (value: unknown) => (typeof value === 'string' && /^https:\/\//.test(value) ? value : null)
const isoDate = (compact: string) => `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`

function epsgOf(properties: Record<string, unknown>): number | null {
  if (finite(properties['proj:epsg'])) return properties['proj:epsg']
  const match = /^EPSG:(\d+)$/i.exec(String(properties['proj:code'] ?? ''))
  return match ? Number(match[1]) : null
}

function bboxOf(item: StacItem): StacBbox | null {
  const box = item.bbox
  return Array.isArray(box) && box.length === 4 && box.every(finite) ? (box as StacBbox) : null
}

/** The BCGS tile a LidarBC file name carries: `bc_093g097_3_2_2_…` (1:2,500) or `bc_093g097_…` (1:20,000). */
export function maptileOf(href: string): string | null {
  const name = href.split('/').pop() ?? ''
  return /^bc_(\d{3}[a-p]\d{3}(?:_\d_\d_\d)?)_/i.exec(name)?.[1]?.toLowerCase() ?? null
}

/** The flight dates a file name carries, else the delivery's year. */
export function flightDate(href: string, delivery: string | null, properties: Record<string, unknown>): FlightDate {
  if (properties['lidarbc:datetime_unknown'] === true) return { year: null }
  const deliveryYear = Number(/\/(\d{4})$/.exec(delivery ?? '')?.[1])
  const name = href.split('/').pop() ?? ''
  const dates = /_((?:19|20)\d{6})_((?:19|20)\d{6})(?:_dsm)?\.(?:laz|tiff?)$/i.exec(name)
  const datetime = text(properties.datetime) ?? text(properties.start_datetime)
  const year = Number.isInteger(deliveryYear) && deliveryYear > 1990 ? deliveryYear : Number(datetime?.slice(0, 4))
  if (!Number.isInteger(year) || year < 1990) return { year: null }
  if (dates && dates[1].startsWith(String(year))) return { year, from: isoDate(dates[1]), to: isoDate(dates[2]) }
  return { year }
}

function deliveryOf(item: StacItem): string {
  const delivery = text(item.properties['lidarbc:delivery'])
  if (delivery) return delivery
  return item.id.startsWith('albers10k2m') ? 'albers 2 m' : 'not stated'
}

/** An elevation item as a tile, or null without a DEM on https. */
export function parseElevationItem(item: StacItem): ElevationTile | null {
  const demHref = https(item.assets.dem?.href)
  if (!demHref) return null
  const delivery = deliveryOf(item)
  const p = item.properties
  const band = (item.assets.dem['raster:bands'] as { statistics?: { valid_percent?: unknown } }[] | undefined)?.[0]
  const transform = p['proj:transform']
  const dsmHref = https(item.assets.dsm?.href)
  return {
    id: item.id,
    delivery,
    maptile: maptileOf(demHref),
    date: flightDate(demHref, text(p['lidarbc:delivery']), p),
    epsg: epsgOf(p),
    cellM: Array.isArray(transform) && finite(transform[0]) ? Math.abs(transform[0]) : null,
    dem: { href: demHref, bytes: finite(item.assets.dem['file:size']) ? item.assets.dem['file:size'] : null },
    dsm: dsmHref ? { href: dsmHref } : null,
    validPercent: finite(band?.statistics?.valid_percent) ? band.statistics.valid_percent : null,
    bbox: bboxOf(item),
    footprint: item.geometry ?? null,
  }
}

/** A point-cloud item as a tile, or null without a LAZ on https. */
export function parsePointCloudItem(item: StacItem): PointCloudTile | null {
  const lazHref = https(item.assets.laz?.href)
  if (!lazHref) return null
  const p = item.properties
  const copcHref = https(item.assets.copc?.href)
  const bytes = (asset: StacItem['assets'][string] | undefined) =>
    finite(asset?.['file:size']) ? asset['file:size'] : null
  return {
    id: item.id,
    delivery: deliveryOf(item),
    maptile: maptileOf(lazHref),
    date: flightDate(lazHref, text(p['lidarbc:delivery']), p),
    epsg: epsgOf(p),
    laz: { href: lazHref, bytes: bytes(item.assets.laz) },
    copc: copcHref ? { href: copcHref, bytes: bytes(item.assets.copc) } : null,
    points: finite(p['pc:count']) ? p['pc:count'] : null,
    lasVersion: text(p['las:version']),
    pointFormat: finite(p['las:point_format']) ? p['las:point_format'] : null,
    bbox: bboxOf(item),
    footprint: item.geometry ?? null,
  }
}

/** A sum and how many of the files it adds up, so a total of some sizes is never shown as all of them. */
export interface KnownSum {
  total: number
  known: number
  of: number
}
const sum = (values: (number | null)[]): KnownSum => {
  const known = values.filter(finite)
  return { total: known.reduce((a, b) => a + b, 0), known: known.length, of: values.length }
}

/** One delivery over the area: what was flown when, and every file it left. */
export interface CatalogueAcquisition {
  delivery: string
  year: number | null
  from?: string
  to?: string
  dem: ElevationTile[]
  pointclouds: PointCloudTile[]
  dsmTiles: number
  copcTiles: number
  demBytes: KnownSum
  lazBytes: KnownSum
  copcBytes: KnownSum
  points: KnownSum
  /** DEM tiles below `PARTIAL_VALID_PERCENT` valid cells: flood-mapping strips, survey edges. */
  partialTiles: number
  /** The DEM grid: 1 m tiles, 1:20,000 sheets or the 2 m mosaic. */
  cellsM: number[]
}

/**
 * Elevation and point-cloud tiles grouped by delivery (sheet and year), newest first; the mosaic of
 * unknown date last. A delivery's dates are the earliest and latest its file names give.
 */
export function groupCatalogue(
  dem: readonly ElevationTile[],
  pointclouds: readonly PointCloudTile[],
): CatalogueAcquisition[] {
  const groups = new Map<string, { dem: ElevationTile[]; pointclouds: PointCloudTile[] }>()
  const group = (delivery: string) => {
    let entry = groups.get(delivery)
    if (!entry) groups.set(delivery, (entry = { dem: [], pointclouds: [] }))
    return entry
  }
  for (const tile of dem) group(tile.delivery).dem.push(tile)
  for (const tile of pointclouds) group(tile.delivery).pointclouds.push(tile)
  const acquisitions = [...groups.entries()].map(([delivery, { dem, pointclouds }]): CatalogueAcquisition => {
    const dates = [...dem, ...pointclouds].map((tile) => tile.date)
    const year = dates.find((date) => date.year !== null)?.year ?? null
    const from = dates.flatMap((date) => (date.from ? [date.from] : [])).sort()
    const to = dates.flatMap((date) => (date.to ? [date.to] : [])).sort()
    const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id)
    return {
      delivery,
      year,
      ...(from.length ? { from: from[0], to: to.at(-1) } : {}),
      dem: [...dem].sort(byId),
      pointclouds: [...pointclouds].sort(byId),
      dsmTiles: dem.filter((tile) => tile.dsm).length,
      copcTiles: pointclouds.filter((tile) => tile.copc).length,
      demBytes: sum(dem.map((tile) => tile.dem.bytes)),
      lazBytes: sum(pointclouds.map((tile) => tile.laz.bytes)),
      copcBytes: sum(pointclouds.filter((tile) => tile.copc).map((tile) => tile.copc!.bytes)),
      points: sum(pointclouds.map((tile) => tile.points)),
      partialTiles: dem.filter((tile) => tile.validPercent !== null && tile.validPercent < PARTIAL_VALID_PERCENT)
        .length,
      cellsM: [...new Set(dem.flatMap((tile) => (tile.cellM ? [Math.round(tile.cellM * 100) / 100] : [])))].sort(),
    }
  })
  return acquisitions.sort(
    (a, b) => (b.year ?? -Infinity) - (a.year ?? -Infinity) || a.delivery.localeCompare(b.delivery),
  )
}

/** What a search covers: a box, or a drawn block the server tests each footprint against. */
export type CatalogueArea = { bbox: StacBbox; shape?: Geometry }

/** Refuses an area too wide or not a box, with the sentence the panel prints. */
export function checkCatalogueArea(area: CatalogueArea): string | null {
  const [west, south, east, north] = area.bbox
  if (!area.bbox.every(Number.isFinite) || west >= east || south >= north) return 'Choose an area to search.'
  if (east - west > CATALOGUE_MAX_SPAN_DEG || north - south > CATALOGUE_MAX_SPAN_DEG)
    return `Zoom in: the catalogue is searched over at most ${CATALOGUE_MAX_SPAN_DEG}° each way (a block and its surroundings).`
  return null
}

/** The search body for one collection: the area, big fields left out. */
export function catalogueSearchBody(collection: string, area: CatalogueArea) {
  return {
    collections: [collection],
    ...(area.shape
      ? { intersects: area.shape }
      : { bbox: area.bbox.map((v) => Math.round(v * 1e6) / 1e6) as StacBbox }),
    limit: CATALOGUE_PAGE,
    // The UTM outline, the LAS schema and per-dimension statistics are most of an item's bytes.
    fields: { exclude: ['properties.proj:geometry', 'properties.pc:schemas', 'properties.pc:statistics'] },
  }
}

export interface CatalogueSearch {
  acquisitions: CatalogueAcquisition[]
  /** True when a collection had more items than `CATALOGUE_MAX_ITEMS`. */
  truncated: boolean
  elevationItems: number
  pointCloudItems: number
}

/** Both LiDAR collections over the area, grouped by delivery. */
export async function searchLidarCatalogue(
  area: CatalogueArea,
  { fetch, signal, api = LIDAR_STAC_API }: { fetch: StacFetch; signal?: AbortSignal; api?: string },
): Promise<CatalogueSearch> {
  const refused = checkCatalogueArea(area)
  if (refused) throw Error(refused)
  const options = { fetch, signal, maxItems: CATALOGUE_MAX_ITEMS }
  const [elevation, pointcloud] = await Promise.all([
    searchStac(api, catalogueSearchBody(LIDAR_STAC_ELEVATION, area), options),
    searchStac(api, catalogueSearchBody(LIDAR_STAC_POINTCLOUD, area), options),
  ])
  const dem = elevation.items.flatMap((item) => parseElevationItem(item) ?? [])
  const clouds = pointcloud.items.flatMap((item) => parsePointCloudItem(item) ?? [])
  return {
    acquisitions: groupCatalogue(dem, clouds),
    truncated: elevation.truncated || pointcloud.truncated,
    elevationItems: elevation.items.length,
    pointCloudItems: pointcloud.items.length,
  }
}
