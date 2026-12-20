/**
 * Terrain a pack keeps: Terrarium elevation tiles (drawn by MapLibre itself as hillshade and
 * elevation bands, `color-relief`), and slope-angle and aspect tiles the phone computes from them at
 * download time with the toolkit's own `terrainAnalysisRgba`, since MapLibre draws neither. Each
 * derived tile reads its elevation tile and a one-pixel border from the eight around it, so tiles
 * meet without a seam; at the pack's edge the border is missing and the maths falls back to
 * one-sided differences. An optional baked hillshade is drawn the same way (`hillshadeRgba`), for
 * packs where MapLibre Native's own hillshade shows tile seams (`docs/offline-packs.md`). Decoding a PNG is passed in (`fast-png` on the phone).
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

/** Raster tiles drawn from the elevation tiles at download time. `hillshade` is the optional baked relief. */
export type DerivedKind = 'slope' | 'aspect' | 'hillshade'
export const DERIVED_KINDS: readonly DerivedKind[] = ['slope', 'aspect', 'hillshade']
export const isDerivedKind = (value: string): value is DerivedKind =>
  (DERIVED_KINDS as readonly string[]).includes(value)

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

/** Baked hillshade colours: the shadow and highlight `style.ts` gives MapLibre's own hillshade. */
const SHADOW = [0x3d, 0x45, 0x50] as const
/** Alpha steps per side: fewer steps keep the PNG small (about 30 KB a tile) with no visible banding. */
const SHADE_LEVELS = 32
const SHADOW_ALPHA = 0.72
const HIGHLIGHT_ALPHA = 0.45

/**
 * Hillshade for the inside of a bordered grid (`(size + 2)²`, row 0 north) as RGBA: Horn's gradient,
 * light from the north-west 45° above the horizon, faces turned from the light drawn as a translucent
 * shadow and faces turned toward it as a translucent highlight, flat ground clear. Every cell reads
 * its eight neighbours, so a tile's edge uses the next tile's pixels and tiles meet without a seam;
 * a missing neighbour (the pack's edge) counts as level with the cell.
 */
export function hillshadeRgba(
  elevations: ArrayLike<number>,
  cellSizeMeters: number,
  size = DEM_TILE,
): Uint8ClampedArray {
  const w = size + 2
  const out = new Uint8ClampedArray(size * size * 4)
  const flat = Math.SQRT1_2
  for (let row = 0; row < size; row++)
    for (let col = 0; col < size; col++) {
      const i = (row + 1) * w + col + 1
      const z0 = elevations[i]
      if (!Number.isFinite(z0)) continue
      const at = (j: number) => (Number.isFinite(elevations[j]) ? elevations[j] : z0)
      const nw = at(i - w - 1),
        n = at(i - w),
        ne = at(i - w + 1),
        west = at(i - 1),
        east = at(i + 1),
        sw = at(i + w - 1),
        s = at(i + w),
        se = at(i + w + 1)
      const dzdx = (ne + 2 * east + se - (nw + 2 * west + sw)) / (8 * cellSizeMeters)
      const dzdy = (sw + 2 * s + se - (nw + 2 * n + ne)) / (8 * cellSizeMeters)
      // The surface normal (east, north, up) against light from the north-west at 45°.
      const light = (dzdx * 0.5 + dzdy * 0.5 + Math.SQRT1_2) / Math.hypot(dzdx, dzdy, 1)
      const o = (row * size + col) * 4
      if (light < flat) {
        const q = Math.round(Math.min(1, (flat - light) / flat) * SHADE_LEVELS) / SHADE_LEVELS
        out[o] = SHADOW[0]
        out[o + 1] = SHADOW[1]
        out[o + 2] = SHADOW[2]
        out[o + 3] = Math.round(q * 255 * SHADOW_ALPHA)
      } else {
        const q = Math.round(Math.min(1, (light - flat) / (1 - flat)) * SHADE_LEVELS) / SHADE_LEVELS
        out[o] = out[o + 1] = out[o + 2] = 255
        out[o + 3] = Math.round(q * 255 * HIGHLIGHT_ALPHA)
      }
    }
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
  const cellSizeMeters = tileCellSizeMeters(z, y, size)
  if (kind === 'hillshade') {
    const shade = hillshadeRgba(elevations, cellSizeMeters, size)
    for (let i = 3; i < shade.length; i += 4) if (shade[i]) return encodePng(shade, size, size)
    return null
  }
  const rgba = terrainAnalysisRgba(kind, {
    width: w,
    height: w,
    elevations,
    cellSizeMeters,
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

export const TERRAIN_OVERLAYS: readonly {
  value: TerrainOverlay
  label: string
  needs: 'elevation' | 'slope' | 'aspect'
}[] = [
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
