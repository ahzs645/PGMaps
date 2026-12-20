import { polygonTiles, type StreetPolygon } from './streetPolygon'
import type { MapBounds } from '@/lib/mapApps/places'
import { PMTILES_PREFIX_BYTES, pmtilesPrefix, pmtilesTileId } from '@/lib/offlinePacks/pmtiles'
// User-initiated downloads only. Leave headroom below https://openfreemap.org/tos/ for resources and transport.
export const MAX_TILES = 512
export const MAX_BYTES = 40_000_000
export const MIN_ZOOM = 6
export type Detail = 7 | 9 | 12 | 14
// A province-wide overview needs the low levels to fit on a phone. Keep
// existing local archives and in-progress downloads on their original grid.
export const firstZoom = (detail?: Detail) => (detail === 7 ? 4 : MIN_ZOOM)
export const validDetail = (z: unknown): z is Detail => z === 7 || z === 9 || z === 12 || z === 14

export type Tile = { z: number; x: number; y: number; id: number }

export const planet = 'https://tiles.openfreemap.org/planet'
export function basemapVersion(url: unknown) {
  return typeof url === 'string'
    ? /^https:\/\/tiles\.openfreemap\.org\/planet\/([a-z0-9_-]+)\/\{z\}\/\{x\}\/\{y\}\.pbf$/i.exec(url)?.[1]
    : undefined
}

export function validBounds(b: MapBounds) {
  return (
    Array.isArray(b) &&
    b.length === 4 &&
    b.every(Number.isFinite) &&
    b[0] >= -180 &&
    b[2] <= 180 &&
    b[0] < b[2] &&
    b[1] >= -85.051129 &&
    b[3] <= 85.051129 &&
    b[1] < b[3]
  )
}

// PMTiles v3 indexes each level in Hilbert order. Only zooms through 14 are needed here.
export const tileId = pmtilesTileId

/** Count before enumerating, even if someone asks for an entire continent. */
export function planTiles(bounds: MapBounds, maxZoom: Detail, polygon?: StreetPolygon) {
  const [west, south, east, north] = bounds
  if (!validBounds(bounds) || !validDetail(maxZoom)) throw Error('Invalid download area.')
  const min = firstZoom(maxZoom)
  if (polygon !== undefined) return polygonTiles(polygon, bounds, min, maxZoom, MAX_TILES, tileId)
  let count = 0
  const tiles: Tile[] = []
  for (let z = min; z <= maxZoom; z++) {
    const n = 2 ** z
    const index = (v: number) => Math.max(0, Math.min(n - 1, Math.floor(v * n)))
    const col = (lng: number) => index((lng + 180) / 360)
    const row = (lat: number) => index((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2)
    const left = col(west),
      right = col(east),
      top = row(north),
      bottom = row(south)
    count += (right - left + 1) * (bottom - top + 1)
    if (count > MAX_TILES) continue
    for (let x = left; x <= right; x++) for (let y = top; y <= bottom; y++) tiles.push({ x, y, z, id: tileId(z, x, y) })
  }
  return { count, tiles: count > MAX_TILES ? [] : tiles.sort((a, b) => a.id - b.id) }
}

/**
 * The fixed 127-byte header of a PMTiles v3 archive (https://github.com/protomaps/PMTiles, spec v3):
 * enough to know what the archive holds and where, without reading its directories.
 *
 * Pure: no DOM, React Native or network access.
 */
export const PMTILES_HEADER_BYTES = 127

export type PmtilesTileType = 'mvt' | 'png' | 'jpeg' | 'webp' | 'avif' | 'unknown'

export interface PmtilesHeader {
  tileType: PmtilesTileType
  minZoom: number
  maxZoom: number
  /** [west, south, east, north], degrees. */
  bounds: [number, number, number, number]
  center: { zoom: number; lon: number; lat: number }
}

const TILE_TYPES: Record<number, PmtilesTileType> = { 1: 'mvt', 2: 'png', 3: 'jpeg', 4: 'webp', 5: 'avif' }

/** Reads the header. Throws when the bytes are not a PMTiles v3 archive. */
export function readPmtilesHeader(bytes: Uint8Array): PmtilesHeader {
  if (bytes.length < PMTILES_HEADER_BYTES) throw Error('This file is too short to be a PMTiles archive.')
  const magic = String.fromCharCode(...bytes.subarray(0, 7))
  if (magic !== 'PMTiles') throw Error('This file is not a PMTiles archive.')
  if (bytes[7] !== 3) throw Error(`This PMTiles archive is version ${bytes[7]}; the map reads version 3.`)
  const view = new DataView(bytes.buffer, bytes.byteOffset, PMTILES_HEADER_BYTES)
  const e7 = (at: number) => view.getInt32(at, true) / 1e7
  return {
    tileType: TILE_TYPES[bytes[99]] ?? 'unknown',
    minZoom: bytes[100],
    maxZoom: bytes[101],
    bounds: [e7(102), e7(106), e7(110), e7(114)],
    center: { zoom: bytes[118], lon: e7(119), lat: e7(123) },
  }
}

// https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md
// One root directory fits all 512 entries. Reserve its space so tiles can stream directly to disk.
export const PREFIX = PMTILES_PREFIX_BYTES
export type Entry = { id: number; length: number }
export function archivePrefix(entries: Entry[], bounds: MapBounds, maxZoom: Detail, metadataLength: number) {
  if (!entries.length || entries.length > MAX_TILES) throw Error('No usable basemap tiles for this area.')
  // Clustered, uncompressed directory and tiles, MVT: the pack archives share the writer.
  return pmtilesPrefix(entries, { tileType: 'mvt', minZoom: firstZoom(maxZoom), maxZoom, bounds, metadataLength })
}
