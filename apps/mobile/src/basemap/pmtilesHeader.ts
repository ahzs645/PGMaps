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
