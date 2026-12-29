/**
 * The header and root directory of a single-level PMTiles v3 archive
 * (https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md), written for tiles streamed to
 * disk in tile-id order: the caller reserves `PMTILES_PREFIX_BYTES` at the start of the file, appends
 * the metadata and the tiles, then writes this prefix over the reserved bytes. The street basemap
 * (`fieldNotes/streetTiles.ts`) and every pack archive share it.
 *
 * Pure: no DOM, React Native or network access.
 */
import type { PmtilesTileType } from '@/lib/fieldNotes/streetTiles'

/** The fixed v3 header (`readPmtilesHeader` in `fieldNotes/streetTiles.ts` reads it back). */
const PMTILES_HEADER_BYTES = 127

/** The spec keeps the header and the root directory inside the first 16 KiB, which clients read in one request. */
export const PMTILES_PREFIX_BYTES = 16384

/**
 * The most entries one root directory is allowed here. Each entry takes at most 10 bytes in the
 * directory (id delta, run length, length, offset) at the zooms a pack keeps, so 1,600 always fits
 * the 16 KiB prefix. A pack that needs more splits its area, never writes leaf directories.
 */
export const PMTILES_MAX_ENTRIES = 1600

export type PmtilesEntry = { id: number; length: number }

const TILE_TYPE_CODES: Record<Exclude<PmtilesTileType, 'unknown'>, number> = {
  mvt: 1,
  png: 2,
  jpeg: 3,
  webp: 4,
  avif: 5,
}

export interface PmtilesPrefixOptions {
  tileType: Exclude<PmtilesTileType, 'unknown'>
  minZoom: number
  maxZoom: number
  /** [west, south, east, north] in degrees. */
  bounds: readonly [number, number, number, number]
  /** Bytes of JSON metadata written straight after the prefix. */
  metadataLength: number
  /** Zoom the archive's centre opens at; defaults to `maxZoom`. */
  centerZoom?: number
  /** The tiles are gzipped. The directory never is. */
  gzipped?: boolean
  /** Refuse more entries than this (the street basemap keeps its own 512). */
  maxEntries?: number
}

/**
 * The 16 KiB prefix for `entries`, which must be sorted by id and laid out contiguously in that
 * order after the metadata. The directory is uncompressed (compression byte 1), as are the tiles unless
 * `gzipped`, and the archive is clustered.
 */
export function pmtilesPrefix(entries: readonly PmtilesEntry[], options: PmtilesPrefixOptions): Uint8Array {
  const limit = Math.min(options.maxEntries ?? PMTILES_MAX_ENTRIES, PMTILES_MAX_ENTRIES)
  if (!entries.length || entries.length > limit) throw Error('No usable tiles for this area.')
  const prefix = new Uint8Array(PMTILES_PREFIX_BYTES)
  const header = new DataView(prefix.buffer)
  let pos = PMTILES_HEADER_BYTES
  function varint(n: number) {
    if (!Number.isSafeInteger(n) || n < 0) throw Error('Invalid tile directory.')
    while (n >= 128) {
      if (pos >= PMTILES_PREFIX_BYTES) throw Error('Tile directory overflow.')
      prefix[pos++] = (n & 127) | 128
      n = Math.floor(n / 128)
    }
    if (pos >= PMTILES_PREFIX_BYTES) throw Error('Tile directory overflow.')
    prefix[pos++] = n
  }
  varint(entries.length)
  let previous = 0
  for (const entry of entries) {
    if (entry.id < previous) throw Error('Tiles must be in tile-id order.')
    varint(entry.id - previous)
    previous = entry.id
  }
  for (let i = 0; i < entries.length; i++) varint(1) // one tile per entry
  for (const e of entries) varint(e.length)
  entries.forEach((_, i) => varint(i === 0 ? 1 : 0)) // contiguous in id order
  prefix.set([80, 77, 84, 105, 108, 101, 115, 3])
  const tileBytes = entries.reduce((total, e) => total + e.length, 0)
  const dataOffset = PMTILES_PREFIX_BYTES + options.metadataLength
  // The high 32 bits of each uint64 stay zero under every pack budget.
  ;[
    PMTILES_HEADER_BYTES,
    pos - PMTILES_HEADER_BYTES,
    PMTILES_PREFIX_BYTES,
    options.metadataLength,
    dataOffset,
    0,
    dataOffset,
    tileBytes,
    entries.length,
    entries.length,
    entries.length,
  ].forEach((v, i) => header.setUint32(8 + i * 8, v, true))
  // clustered, uncompressed directory, the tiles' compression and type, zoom range
  prefix.set([1, 1, options.gzipped ? 2 : 1, TILE_TYPE_CODES[options.tileType], options.minZoom, options.maxZoom], 96)
  const coord = (at: number, n: number) => header.setInt32(at, Math.round(n * 1e7), true)
  options.bounds.forEach((n, i) => coord(102 + i * 4, n))
  prefix[118] = options.centerZoom ?? options.maxZoom
  coord(119, (options.bounds[0] + options.bounds[2]) / 2)
  coord(123, (options.bounds[1] + options.bounds[3]) / 2)
  return prefix
}

/** PMTiles v3 tile id: the Hilbert index inside zoom `z`, after every tile of the zooms before it. */
export function pmtilesTileId(z: number, x: number, y: number) {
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
