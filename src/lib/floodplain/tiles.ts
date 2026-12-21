/**
 * stac-floodplains-bc's 10 m UTM COGs as Web Mercator map tiles: the part of the COG a tile needs
 * (the Sentinel-2 reader's `tileReadWindow`, at the coarsest overview the tile can use), each tile
 * pixel then taking the nearest read cell and a colour by the chosen look. `change` draws tree loss,
 * tree gain and other change over a faint floodplain; `landcover` a classified year in IO LULC's
 * colours. No data is clear. DOM-free; the protocol over it is `tileProtocol.ts`.
 */
import { tilePointLonLat, tileReadWindow, SENTINEL_TILE_SIZE as TILE, type TileRead } from '@/lib/sentinel2/tiles'
import { utm } from '@/lib/sentinel2/window'
import { IO_LULC_CLASSES, TREES, transitionFrom, transitionTo } from './transition'

export { tileReadWindow, type TileRead }
export const FLOODPLAIN_TILE_PROTOCOL = 'pgmaps-floodplain'
export const FLOODPLAIN_TILE_SIZE = TILE
/** Below this the COGs' coarsest overview (about 320 m) is all there is; nothing is drawn. */
export const FLOODPLAIN_TILE_MIN_ZOOM = 6
export const FLOODPLAIN_TILE_MAX_ZOOM = 18

export type FloodplainLook = 'change' | 'landcover'
type Rgba = readonly [number, number, number, number]

/** The change look's colours, shared with its legend. */
export const CHANGE_COLOURS = {
  loss: '#d7301f',
  gain: '#1a9850',
  other: '#f4a259',
  stable: '#8fa3b8',
} as const
export const CHANGE_LABELS = {
  loss: 'Tree loss (trees in 2017, not in 2023)',
  gain: 'Tree gain (trees in 2023, not in 2017)',
  other: 'Other class change',
  stable: 'Floodplain, no change',
} as const
const STABLE_ALPHA = 90

const rgba = (hex: string, alpha = 255): Rgba => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
  alpha,
]
const CHANGE_RGBA = {
  loss: rgba(CHANGE_COLOURS.loss),
  gain: rgba(CHANGE_COLOURS.gain),
  other: rgba(CHANGE_COLOURS.other),
  stable: rgba(CHANGE_COLOURS.stable, STABLE_ALPHA),
}
const CLASS_RGBA = new Map(IO_LULC_CLASSES.filter((c) => c.code !== 0).map((c) => [c.code, rgba(c.color)]))

/** Which change a transition code is, for the colour and the legend. */
export function changeKind(code: number): keyof typeof CHANGE_COLOURS {
  const from = transitionFrom(code),
    to = transitionTo(code)
  if (from === to) return 'stable'
  if (from === TREES) return 'loss'
  if (to === TREES) return 'gain'
  return 'other'
}

/** A cell's colour in a look, or null for clear. */
export function lookColour(look: FloodplainLook, value: number, nodata: number | null): Rgba | null {
  if (value === nodata || Number.isNaN(value)) return null
  if (look === 'landcover') return CLASS_RGBA.get(value) ?? null
  if (value < 0) return null
  return CHANGE_RGBA[changeKind(value)]
}

/** Projected grid points per tile side; each tile pixel is interpolated between them. */
const WARP_GRID = 16

/** A read window's cells (`read.width` × `read.height`, north up) on a tile's 256 × 256 pixels. */
export function warpCodes(
  read: TileRead,
  cells: ArrayLike<number>,
  nodata: number | null,
  look: FloodplainLook,
  z: number,
  x: number,
  y: number,
): Uint8ClampedArray {
  const projection = utm(read.epsg)
  const step = TILE / WARP_GRID
  const grid: [number, number][] = []
  for (let gy = 0; gy <= WARP_GRID; gy++)
    for (let gx = 0; gx <= WARP_GRID; gx++)
      grid.push(projection.forward(tilePointLonLat(z, x, y, gx * step, gy * step)) as [number, number])
  const [minX, , , maxY] = read.bbox
  const out = new Uint8ClampedArray(TILE * TILE * 4)
  for (let py = 0; py < TILE; py++) {
    const fy = (py + 0.5) / step
    const gy = Math.min(WARP_GRID - 1, Math.floor(fy))
    const ty = fy - gy
    for (let px = 0; px < TILE; px++) {
      const fx = (px + 0.5) / step
      const gx = Math.min(WARP_GRID - 1, Math.floor(fx))
      const tx = fx - gx
      const a = grid[gy * (WARP_GRID + 1) + gx],
        b = grid[gy * (WARP_GRID + 1) + gx + 1]
      const c = grid[(gy + 1) * (WARP_GRID + 1) + gx],
        d = grid[(gy + 1) * (WARP_GRID + 1) + gx + 1]
      const ux = (a[0] * (1 - tx) + b[0] * tx) * (1 - ty) + (c[0] * (1 - tx) + d[0] * tx) * ty
      const uy = (a[1] * (1 - tx) + b[1] * tx) * (1 - ty) + (c[1] * (1 - tx) + d[1] * tx) * ty
      const column = Math.floor((ux - minX) / read.pixelM),
        row = Math.floor((maxY - uy) / read.pixelM)
      if (column < 0 || row < 0 || column >= read.width || row >= read.height) continue
      const colour = lookColour(look, cells[row * read.width + column], nodata)
      if (!colour) continue
      out.set(colour, (py * TILE + px) * 4)
    }
  }
  return out
}

/** The tile template for one COG in one look. */
export function floodplainTileUrl(epsg: number, cogHref: string, look: FloodplainLook): string {
  return `${FLOODPLAIN_TILE_PROTOCOL}://${epsg}/{z}/{x}/{y}?look=${look}&cog=${encodeURIComponent(cogHref)}`
}

export interface FloodplainTileRequest {
  epsg: number
  z: number
  x: number
  y: number
  look: FloodplainLook
  cogHref: string
}

/** A tile request's parts, or null for anything that is not a floodplain tile on the catalogue's bucket. */
export function parseFloodplainTileUrl(url: string, allowedPrefix: string): FloodplainTileRequest | null {
  const match = /^pgmaps-floodplain:\/\/(\d+)\/(\d+)\/(\d+)\/(\d+)\?look=(change|landcover)&cog=([^&]+)$/.exec(url)
  if (!match) return null
  const cogHref = decodeURIComponent(match[6])
  if (!cogHref.startsWith(allowedPrefix)) return null
  const [epsg, z, x, y] = match.slice(1, 5).map(Number)
  return { epsg, z, x, y, look: match[5] as FloodplainLook, cogHref }
}
