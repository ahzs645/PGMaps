import type { MapBounds } from '@/lib/mapApps/places'
import { PMTILES_HEADER_BYTES } from '../basemap/pmtilesHeader'
import { MAX_TILES, MIN_ZOOM, type Detail } from './area'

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
  for (const _ of entries) varint(1) // one tile per entry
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
  prefix.set([1, 1, 1, 1, MIN_ZOOM, maxZoom], 96) // clustered, uncompressed directory and tiles, MVT
  const coord = (at: number, n: number) => header.setInt32(at, Math.round(n * 1e7), true)
  bounds.forEach((n, i) => coord(102 + i * 4, n))
  prefix[118] = maxZoom
  coord(119, (bounds[0] + bounds[2]) / 2)
  coord(123, (bounds[1] + bounds[3]) / 2)
  return prefix
}
