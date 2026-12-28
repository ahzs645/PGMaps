/**
 * ETH Global Canopy Height 2020 (Lang et al.), read from Esri's Living Atlas tiled image service:
 * 256 px LERC tiles of one byte a cell (metres) on a lon/lat grid, origin 180° W, 84° N, the finest
 * level 13 at 0.3″ (about 9 m north–south, 5.4 m east–west at 54° N). Checked 2 December 2026: CORS
 * `*`, values 0–34 m round Prince George, cells outside the data masked.
 *
 * The plan draws it as 512 px Web Mercator tiles like Meta CHM v2's, each cell the ETH cell under its
 * centre (nearest, never blended), from the level whose cells are just finer than the map tile's. A
 * saved file keeps ETH's own lon/lat grid. DOM and network free: the caller fetches and decodes tiles.
 */
import { mercatorLonLat, type LonLatBounds } from './metaChm'

export const ETH_SERVICE_URL =
  'https://tiledimageservices.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/10m_Tree_Canopy_Height/ImageServer'
/** The service's finest level and its cell, degrees. */
export const ETH_MAX_LEVEL = 13
export const ETH_FINEST_DEG = 1 / 12_000
export const ETH_TILE_SIZE = 256
const ORIGIN_LON = -180
const ORIGIN_LAT = 84

/** Cell size of a level, degrees. */
export const ethCellDeg = (level: number) => ETH_FINEST_DEG * 2 ** (ETH_MAX_LEVEL - level)

export const ethTileUrl = (level: number, row: number, col: number, base = ETH_SERVICE_URL) =>
  `${base}/tile/${level}/${row}/${col}`

/** The coarsest level whose cells are no larger than `degPerPixel`, else the finest. */
export function ethLevelFor(degPerPixel: number) {
  const level = Math.ceil(ETH_MAX_LEVEL - Math.log2(degPerPixel / ETH_FINEST_DEG) - 1e-9)
  return Math.max(0, Math.min(ETH_MAX_LEVEL, level))
}

/** The cell (column, row) of the level's global grid a point falls in, fractional. */
export function ethCell(lon: number, lat: number, level: number): [number, number] {
  const size = ethCellDeg(level)
  return [(lon - ORIGIN_LON) / size, (ORIGIN_LAT - lat) / size]
}

/** The lon/lat of a cell corner of the level's global grid. */
export function ethCellLonLat(col: number, row: number, level: number): [number, number] {
  const size = ethCellDeg(level)
  return [ORIGIN_LON + col * size, ORIGIN_LAT - row * size]
}

/** The tiles a box covers at a level, as rows and columns. */
export function ethTilesIn([w, s, e, n]: LonLatBounds, level: number) {
  const [c0, r0] = ethCell(w, n, level)
  const [c1, r1] = ethCell(e, s, level)
  const tiles: { row: number; col: number }[] = []
  for (let row = Math.floor(r0 / ETH_TILE_SIZE); row <= Math.floor((r1 - 1e-9) / ETH_TILE_SIZE); row++)
    for (let col = Math.floor(c0 / ETH_TILE_SIZE); col <= Math.floor((c1 - 1e-9) / ETH_TILE_SIZE); col++)
      if (row >= 0 && col >= 0) tiles.push({ row, col })
  return tiles
}

/** A decoded tile: 256 × 256 heights and which cells hold data (null: all of them). */
export interface EthTile {
  pixels: ArrayLike<number>
  mask: ArrayLike<number> | null
}

export type EthTileReader = (level: number, row: number, col: number) => Promise<EthTile | null>

/** The map tile size the plan draws in. */
const MAP_TILE = 512

/**
 * A 512 px Web Mercator map tile z/x/y in ETH heights, the ETH cell under each map cell's centre; 0
 * where no tile, or the tile's mask, has data. Reads every ETH tile it needs at once.
 */
export async function ethMercatorTile(z: number, x: number, y: number, read: EthTileReader): Promise<Uint8Array> {
  const world = MAP_TILE * 2 ** z
  const [west, north] = mercatorLonLat(x * MAP_TILE, y * MAP_TILE, Math.log2(world))
  const [east, south] = mercatorLonLat((x + 1) * MAP_TILE, (y + 1) * MAP_TILE, Math.log2(world))
  const level = ethLevelFor((east - west) / MAP_TILE)
  const tiles = ethTilesIn([west, south, east, north], level)
  const read_ = await Promise.all(tiles.map(({ row, col }) => read(level, row, col)))
  const byKey = new Map(tiles.map(({ row, col }, i) => [`${row}/${col}`, read_[i]]))
  const out = new Uint8Array(MAP_TILE * MAP_TILE)
  const size = ethCellDeg(level)
  // Columns share a longitude and rows a latitude: work each out once.
  const cols = new Int32Array(MAP_TILE)
  for (let i = 0; i < MAP_TILE; i++)
    cols[i] = Math.floor((west + ((i + 0.5) / MAP_TILE) * (east - west) - ORIGIN_LON) / size)
  for (let j = 0; j < MAP_TILE; j++) {
    const [, lat] = mercatorLonLat(x * MAP_TILE, y * MAP_TILE + j + 0.5, Math.log2(world))
    const row = Math.floor((ORIGIN_LAT - lat) / size)
    const tileRow = Math.floor(row / ETH_TILE_SIZE),
      inRow = row - tileRow * ETH_TILE_SIZE
    for (let i = 0; i < MAP_TILE; i++) {
      const col = cols[i]
      const tileCol = Math.floor(col / ETH_TILE_SIZE)
      const tile = byKey.get(`${tileRow}/${tileCol}`)
      if (!tile) continue
      const k = inRow * ETH_TILE_SIZE + (col - tileCol * ETH_TILE_SIZE)
      if (tile.mask && !tile.mask[k]) continue
      out[j * MAP_TILE + i] = tile.pixels[k]
    }
  }
  return out
}

/** ETH cells over a box at a level, on ETH's own grid, with 0 where there is no data. */
export interface EthWindow {
  level: number
  /** Global column and row of the window's top-left cell. */
  col0: number
  row0: number
  width: number
  height: number
  data: Uint8Array
}

/** The window of ETH cells a box covers at a level (whole cells), before any is read. */
export function ethWindowSize(bounds: LonLatBounds, level: number) {
  const [w, s, e, n] = bounds
  const [fc0, fr0] = ethCell(w, n, level)
  const [fc1, fr1] = ethCell(e, s, level)
  const col0 = Math.floor(fc0),
    row0 = Math.floor(fr0)
  return { level, col0, row0, width: Math.ceil(fc1) - col0, height: Math.ceil(fr1) - row0 }
}

/** Reads the ETH cells over a box at a level, stitched from its tiles. */
export async function readEthWindow(bounds: LonLatBounds, level: number, read: EthTileReader): Promise<EthWindow> {
  const size = ethWindowSize(bounds, level)
  const data = new Uint8Array(size.width * size.height)
  for (const { row, col } of ethTilesIn(bounds, level)) {
    const tile = await read(level, row, col)
    if (!tile) continue
    const tr0 = row * ETH_TILE_SIZE,
      tc0 = col * ETH_TILE_SIZE
    for (let r = Math.max(tr0, size.row0); r < Math.min(tr0 + ETH_TILE_SIZE, size.row0 + size.height); r++)
      for (let c = Math.max(tc0, size.col0); c < Math.min(tc0 + ETH_TILE_SIZE, size.col0 + size.width); c++) {
        const k = (r - tr0) * ETH_TILE_SIZE + (c - tc0)
        if (tile.mask && !tile.mask[k]) continue
        data[(r - size.row0) * size.width + (c - size.col0)] = tile.pixels[k]
      }
  }
  return { ...size, data }
}

/** The finest level whose window over a box holds at most `maxPixels` cells, or null past level 8. */
export function ethExportLevel(bounds: LonLatBounds, maxPixels: number) {
  for (let level = ETH_MAX_LEVEL; level >= ETH_MAX_LEVEL - 5; level--) {
    const size = ethWindowSize(bounds, level)
    if (size.width > 0 && size.height > 0 && size.width * size.height <= maxPixels) return size
  }
  return null
}

/** A cell's ground size across and down at a latitude, metres. */
export function ethCellSizeM(level: number, lat: number): [number, number] {
  const deg = ethCellDeg(level)
  return [deg * 111_320 * Math.cos((lat * Math.PI) / 180), deg * 111_132]
}
