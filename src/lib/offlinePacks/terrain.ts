/**
 * Terrain a pack keeps: Terrarium elevation tiles (drawn by MapLibre itself as hillshade and
 * elevation bands, `color-relief`), and slope-angle and aspect tiles the phone computes from them at
 * download time with the toolkit's own `terrainAnalysisRgba`, since MapLibre draws neither. Each
 * derived tile reads its elevation tile and a one-pixel border from the eight around it, so tiles
 * meet without a seam; at the pack's edge the border is missing and the maths falls back to
 * one-sided differences. Decoding a PNG is passed in (`fast-png` on the phone).
 *
 * Pure: no DOM, React Native or network access.
 */
import {
  ELEVATION_RAMP,
  terrainAnalysisLegend,
  terrainAnalysisRgba,
  tileCellSizeMeters,
} from '@pgmaps/geo-toolkit/terrain/analysis'
import { decodeTerrariumElevation } from '@pgmaps/geo-toolkit/terrain/terrain'
import { encodePng } from './png'

export const DEM_TILE = 256

export type DerivedKind = 'slope' | 'aspect'
export const DERIVED_KINDS: readonly DerivedKind[] = ['slope', 'aspect']

/** What a PNG decoder hands back (fast-png's `decode` shape); an indexed image carries its palette. */
export interface DecodedPng {
  width: number
  height: number
  channels: number
  data: ArrayLike<number>
  palette?: ArrayLike<ArrayLike<number>>
}
export type DecodePng = (bytes: Uint8Array) => DecodedPng

/** Elevations in metres, row 0 north, from a Terrarium tile (RGB, RGBA or indexed; alpha 0 is missing). */
export function terrariumElevations(image: DecodedPng): Float32Array {
  const { width, height, channels, data, palette } = image
  if (width !== DEM_TILE || height !== DEM_TILE || !(palette ? channels === 1 : channels === 3 || channels === 4))
    throw Error('Unexpected elevation tile.')
  const out = new Float32Array(width * height)
  if (palette) {
    for (let i = 0; i < out.length; i++) {
      const c = palette[data[i]]
      out[i] = !c || (c.length > 3 && c[3] === 0) ? NaN : decodeTerrariumElevation(c[0], c[1], c[2])
    }
    return out
  }
  for (let i = 0, p = 0; i < out.length; i++, p += channels) {
    out[i] = channels === 4 && data[p + 3] === 0 ? NaN : decodeTerrariumElevation(data[p], data[p + 1], data[p + 2])
  }
  return out
}

/** Lowest and highest finite elevation in a set of tiles, rounded out to 50 m. */
export function elevationRange(tiles: Iterable<ArrayLike<number>>): [number, number] | undefined {
  let low = Infinity,
    high = -Infinity
  for (const tile of tiles)
    for (let i = 0; i < tile.length; i++) {
      const v = tile[i]
      if (!Number.isFinite(v)) continue
      if (v < low) low = v
      if (v > high) high = v
    }
  if (!(low <= high)) return
  low = Math.floor(low / 50) * 50
  high = Math.max(low + 50, Math.ceil(high / 50) * 50)
  return [low, high]
}

/**
 * The tile with a one-pixel border from its neighbours (`(size + 2)²` cells, row 0 north).
 * `tile(dx, dy)` gives the neighbour's elevations or null where the pack has none.
 */
export function borderedElevations(
  tile: (dx: number, dy: number) => ArrayLike<number> | null,
  size = DEM_TILE,
): Float32Array {
  const centre = tile(0, 0)
  if (!centre) throw Error('No elevation tile.')
  const w = size + 2
  const out = new Float32Array(w * w).fill(NaN)
  for (let row = 0; row < size; row++)
    for (let col = 0, at = (row + 1) * w + 1, from = row * size; col < size; col++) out[at + col] = centre[from + col]
  const north = tile(0, -1),
    south = tile(0, 1),
    west = tile(-1, 0),
    east = tile(1, 0)
  for (let i = 0; i < size; i++) {
    if (north) out[i + 1] = north[(size - 1) * size + i]
    if (south) out[(w - 1) * w + i + 1] = south[i]
    if (west) out[(i + 1) * w] = west[i * size + size - 1]
    if (east) out[(i + 1) * w + w - 1] = east[i * size]
  }
  const nw = tile(-1, -1),
    ne = tile(1, -1),
    sw = tile(-1, 1),
    se = tile(1, 1)
  if (nw) out[0] = nw[size * size - 1]
  if (ne) out[w - 1] = ne[(size - 1) * size]
  if (sw) out[(w - 1) * w] = sw[size - 1]
  if (se) out[w * w - 1] = se[0]
  return out
}

/**
 * One derived tile as PNG bytes, or null when nothing in it is coloured (MapLibre draws a missing
 * tile as clear). `tile(dx, dy)` reads the elevation tile at `x + dx, y + dy` of zoom `z`.
 */
export function deriveTile(
  kind: DerivedKind,
  z: number,
  y: number,
  tile: (dx: number, dy: number) => ArrayLike<number> | null,
): Uint8Array | null {
  const size = DEM_TILE,
    w = size + 2
  const elevations = borderedElevations(tile, size)
  const rgba = terrainAnalysisRgba(kind, {
    width: w,
    height: w,
    elevations,
    cellSizeMeters: tileCellSizeMeters(z, y, size),
  })
  const out = new Uint8ClampedArray(size * size * 4)
  let drawn = false
  for (let row = 0; row < size; row++) {
    const from = ((row + 1) * w + 1) * 4
    const line = rgba.subarray(from, from + size * 4)
    out.set(line, row * size * 4)
    for (let i = 3; !drawn && i < line.length; i += 4) if (line[i]) drawn = true
  }
  return drawn ? encodePng(out, size, size) : null
}

/** What the phone shows over an offline pack's terrain. */
export type TerrainOverlay = 'none' | 'elevation' | 'slope' | 'aspect'
export interface TerrainView {
  hillshade: boolean
  overlay: TerrainOverlay
}
export const DEFAULT_TERRAIN_VIEW: TerrainView = { hillshade: true, overlay: 'none' }

export const TERRAIN_OVERLAYS: readonly { value: TerrainOverlay; label: string; needs: 'elevation' | DerivedKind }[] = [
  { value: 'elevation', label: 'Elevation bands', needs: 'elevation' },
  { value: 'slope', label: 'Slope angle', needs: 'slope' },
  { value: 'aspect', label: 'Aspect', needs: 'aspect' },
]

/** The legend for an overlay, the same entries the web's terrain analysis lists. */
export function terrainLegend(overlay: TerrainOverlay, range?: readonly [number, number]) {
  if (overlay === 'none') return []
  if (overlay === 'elevation') {
    const [minElevation, maxElevation] = range ?? [500, 2000]
    return terrainAnalysisLegend('elevation', { filter: { minElevation, maxElevation } })
  }
  return terrainAnalysisLegend(overlay)
}

/** `color-relief` colours across the pack's range, matching `terrainAnalysisRgba('elevation')`. */
export function elevationReliefColour(range: readonly [number, number]): unknown[] {
  const [low, high] = range
  const last = ELEVATION_RAMP.length - 1
  const stops: unknown[] = []
  ELEVATION_RAMP.forEach((colour, i) => stops.push(low + ((high - low) * i) / last, colour))
  return ['interpolate', ['linear'], ['elevation'], ...stops]
}
