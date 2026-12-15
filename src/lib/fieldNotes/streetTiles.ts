import { polygonTiles, type StreetPolygon } from './streetPolygon'
import type { MapBounds } from '@/lib/mapApps/places'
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
export function tileId(z: number, x: number, y: number) {
  let id = (4 ** z - 1) / 3
  for (let step = 2 ** (z - 1); step >= 1; step /= 2) {
    const rx = x & step ? 1 : 0,
      ry = y & step ? 1 : 0
    id += step * step * ((3 * rx) ^ ry)
    if (!ry) {
      if (rx) {
        x = step - 1 - x
        y = step - 1 - y
      }
      const temp = x
      x = y
      y = temp
    }
  }
  return id
}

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
export const PREFIX = 16384
export type Entry = { id: number; length: number }
export function archivePrefix(entries: Entry[], bounds: MapBounds, maxZoom: Detail, metadataLength: number) {
  if (!entries.length || entries.length > MAX_TILES) throw Error('No usable basemap tiles for this area.')
  const prefix = new Uint8Array(PREFIX)
  const header = new DataView(prefix.buffer)
  let pos = PMTILES_HEADER_BYTES
  function varint(n: number) {
    if (!Number.isSafeInteger(n) || n < 0) throw Error('Invalid tile directory.')
    while (n >= 128) {
      prefix[pos++] = (n & 127) | 128
      n = Math.floor(n / 128)
    }
    prefix[pos++] = n
  }
  varint(entries.length)
  let previous = 0
  for (const entry of entries) {
    varint(entry.id - previous)
    previous = entry.id
  }
  for (let i = 0; i < entries.length; i++) varint(1) // one tile per entry
  for (const e of entries) varint(e.length)
  entries.forEach((_, i) => varint(i === 0 ? 1 : 0)) // contiguous in Hilbert order
  if (pos > PREFIX) throw Error('Tile directory overflow.')
  prefix.set([80, 77, 84, 105, 108, 101, 115, 3])
  const tileBytes = entries.reduce((total, e) => total + e.length, 0)
  const dataOffset = PREFIX + metadataLength
  // High 32 bits of each uint64 stay zero under the download cap.
  ;[
    PMTILES_HEADER_BYTES,
    pos - PMTILES_HEADER_BYTES,
    PREFIX,
    metadataLength,
    dataOffset,
    0,
    dataOffset,
    tileBytes,
    entries.length,
    entries.length,
    entries.length,
  ].forEach((v, i) => header.setUint32(8 + i * 8, v, true))
  prefix.set([1, 1, 1, 1, firstZoom(maxZoom), maxZoom], 96) // clustered, uncompressed directory and tiles, MVT
  const coord = (at: number, n: number) => header.setInt32(at, Math.round(n * 1e7), true)
  bounds.forEach((n, i) => coord(102 + i * 4, n))
  prefix[118] = maxZoom
  coord(119, (bounds[0] + bounds[2]) / 2)
  coord(123, (bounds[1] + bounds[3]) / 2)
  return prefix
}
