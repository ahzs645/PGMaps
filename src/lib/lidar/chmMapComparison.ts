/**
 * A LiDAR canopy height model against a published canopy height map (Meta CHM v2, ETH 2020), the
 * way `scripts/lidar/chm-compare/compare_chm.py` compares them on Colab: the map is sampled at the
 * centre of every LiDAR cell (nearest map cell, never interpolated), then compared cell for cell at
 * 1 m where the map is that fine, and in square blocks (the map's mean against the LiDAR's highest
 * and mean height) where it is not. A block counts only when 90 % of its LiDAR cells and of its map
 * samples hold a value. Missing cells stay missing; nothing is filled or counted as zero.
 *
 * The samples are only for the figures: a map is drawn on its own grid (`RasterWindow`), never on
 * the LiDAR's. DOM and network free; the projections come from `rasterSources/window.ts`.
 */
import { cellValue } from '@/lib/rasterSources/style'
import type { RasterValues } from '@/lib/rasterSources/types'
import { crsProjection, windowCellOf, type RasterWindow } from '@/lib/rasterSources/window'

/** A north-up LiDAR grid in a projected CRS, heights in metres, `NaN` where there is none. */
export interface LidarGrid {
  epsg: number
  /** [minX, minY, maxX, maxY] of the grid's outer edges. */
  bounds: readonly number[]
  /** Cell size, metres. */
  resolution: number
  width: number
  height: number
  heights: Float32Array
}

/** LiDAR height classes the bias is broken down by, metres: `min ≤ h < max`, as on Colab. */
export const LIDAR_HEIGHT_CLASSES: readonly (readonly [number, number])[] = [
  [0, 2],
  [2, 5],
  [5, 15],
  [15, 25],
  [25, 80],
]
/** The block side the coarse comparison uses, in LiDAR cells (10 m at 1 m). */
export const COMPARISON_BLOCK_CELLS = 10
/** A block counts when this share of its cells hold a value on both sides. */
export const BLOCK_MIN_SHARE = 0.9
/** Maps whose cells are finer than this are compared cell for cell as well. */
export const CELL_COMPARISON_MAX_CELL_M = 2
/**
 * Classes the 10 m difference is drawn in, map less LiDAR in metres: a value is in a class when
 * `min < value <= max`. Display only; the figures are `pairStats`'.
 */
export const DIFFERENCE_CLASSES: readonly { min: number; max: number; color: string; label: string }[] = [
  { min: -Infinity, max: -10, color: '#8e0152', label: '10 m or more low' },
  { min: -10, max: -5, color: '#de77ae', label: '5–10 m low' },
  { min: -5, max: -2, color: '#fde0ef', label: '2–5 m low' },
  { min: -2, max: 2, color: '#f7f7f7', label: 'Within 2 m' },
  { min: 2, max: 5, color: '#e6f5d0', label: '2–5 m high' },
  { min: 5, max: 10, color: '#7fbc41', label: '5–10 m high' },
  { min: 10, max: Infinity, color: '#276419', label: '10 m or more high' },
]

/** RGBA for difference values in `DIFFERENCE_CLASSES`, clear where there is none. */
export function differenceColours(values: ArrayLike<number>): Uint8ClampedArray<ArrayBuffer> {
  const rgb = DIFFERENCE_CLASSES.map((c) => [1, 3, 5].map((n) => parseInt(c.color.slice(n, n + 2), 16)))
  const out = new Uint8ClampedArray(values.length * 4)
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (!Number.isFinite(v)) continue
    const c = DIFFERENCE_CLASSES.findIndex((k) => v > k.min && v <= k.max)
    out.set([...rgb[c], 255], i * 4)
  }
  return out
}

/** Fewer pairs than this give no figures. */
const MIN_PAIRS = 10
/** The projection is evaluated on a lattice this many cells apart and interpolated between. */
const LATTICE_CELLS = 16

export interface ClassBias {
  label: string
  n: number
  biasM: number
}
export interface PairStats {
  n: number
  /** Mean of map less LiDAR, m. */
  biasM: number | null
  maeM: number | null
  rmseM: number | null
  r: number | null
  byClass: ClassBias[]
}
export interface MapComparison {
  /** Share of the LiDAR's cells the map holds a value at. */
  coveredShare: number
  /** Cell for cell, only for maps finer than `CELL_COMPARISON_MAX_CELL_M`. */
  atCell: PairStats | null
  /** Blocks: the map's mean against the LiDAR's highest height. */
  blockMax: PairStats
  /** Blocks: the map's mean against the LiDAR's mean height. */
  blockMean: PairStats
  blockM: number
  /** Map mean less LiDAR mean in each whole block, row by row from the grid's north-west corner. */
  difference: { values: Float32Array; width: number; height: number }
}

/**
 * The map's height at the centre of every LiDAR cell, `NaN` where no window holds a value there.
 * Later windows only fill cells earlier ones left empty.
 */
export function sampleOnLidarGrid(
  grid: LidarGrid,
  windows: readonly RasterWindow[],
  values?: Pick<RasterValues, 'scale' | 'offset' | 'nodata'>,
): Float32Array {
  const out = new Float32Array(grid.width * grid.height).fill(NaN)
  if (!windows.length) return out
  const toLonLat = crsProjection(grid.epsg)
  const extra = new Set(values?.nodata ?? [])
  const latticeCols = Math.ceil(grid.width / LATTICE_CELLS) + 1
  const latticeRows = Math.ceil(grid.height / LATTICE_CELLS) + 1
  // LiDAR cell centre (col, row) → lon/lat, on the lattice.
  const lon = new Float64Array(latticeCols * latticeRows)
  const lat = new Float64Array(latticeCols * latticeRows)
  for (let j = 0; j < latticeRows; j++)
    for (let i = 0; i < latticeCols; i++) {
      const x = grid.bounds[0] + (i * LATTICE_CELLS + 0.5) * grid.resolution
      const y = grid.bounds[3] - (j * LATTICE_CELLS + 0.5) * grid.resolution
      const [a, b] = toLonLat.inverse([x, y]) as [number, number]
      lon[j * latticeCols + i] = a
      lat[j * latticeCols + i] = b
    }
  for (const window of windows) {
    const cellOf = windowCellOf(window)
    const wx = new Float64Array(lon.length)
    const wy = new Float64Array(lon.length)
    for (let k = 0; k < lon.length; k++) [wx[k], wy[k]] = cellOf(lon[k], lat[k])
    const data = window.data
    for (let row = 0; row < grid.height; row++) {
      const j = Math.floor(row / LATTICE_CELLS),
        v = (row - j * LATTICE_CELLS) / LATTICE_CELLS
      for (let col = 0; col < grid.width; col++) {
        const index = row * grid.width + col
        if (!Number.isNaN(out[index])) continue
        const i = Math.floor(col / LATTICE_CELLS),
          u = (col - i * LATTICE_CELLS) / LATTICE_CELLS
        const k00 = j * latticeCols + i,
          k10 = k00 + 1,
          k01 = k00 + latticeCols,
          k11 = k01 + 1
        const cx = (wx[k00] * (1 - u) + wx[k10] * u) * (1 - v) + (wx[k01] * (1 - u) + wx[k11] * u) * v
        const cy = (wy[k00] * (1 - u) + wy[k10] * u) * (1 - v) + (wy[k01] * (1 - u) + wy[k11] * u) * v
        const x = Math.floor(cx),
          y = Math.floor(cy)
        if (x < 0 || y < 0 || x >= window.width || y >= window.height) continue
        const raw = data[y * window.width + x]
        if (!Number.isFinite(raw) || raw === window.nodata || extra.has(raw)) continue
        out[index] = cellValue(raw, values)
      }
    }
  }
  return out
}

/** Map less LiDAR over the cells both hold. */
export function pairStats(map: ArrayLike<number>, lidar: ArrayLike<number>): PairStats {
  let n = 0,
    sumD = 0,
    sumAbs = 0,
    sumSq = 0,
    sa = 0,
    sb = 0,
    saa = 0,
    sbb = 0,
    sab = 0
  const classN = new Array<number>(LIDAR_HEIGHT_CLASSES.length).fill(0)
  const classD = new Array<number>(LIDAR_HEIGHT_CLASSES.length).fill(0)
  for (let i = 0; i < map.length; i++) {
    const a = map[i],
      b = lidar[i]
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue
    const d = a - b
    n++
    sumD += d
    sumAbs += Math.abs(d)
    sumSq += d * d
    sa += a
    sb += b
    saa += a * a
    sbb += b * b
    sab += a * b
    const c = LIDAR_HEIGHT_CLASSES.findIndex(([lo, hi]) => b >= lo && b < hi)
    if (c >= 0) {
      classN[c]++
      classD[c] += d
    }
  }
  if (n < MIN_PAIRS) return { n, biasM: null, maeM: null, rmseM: null, r: null, byClass: [] }
  const va = saa - (sa * sa) / n,
    vb = sbb - (sb * sb) / n
  return {
    n,
    biasM: sumD / n,
    maeM: sumAbs / n,
    rmseM: Math.sqrt(sumSq / n),
    r: va > 0 && vb > 0 ? (sab - (sa * sb) / n) / Math.sqrt(va * vb) : null,
    byClass: LIDAR_HEIGHT_CLASSES.flatMap(([lo, hi], c) =>
      classN[c] >= MIN_PAIRS ? [{ label: `${lo}–${hi} m`, n: classN[c], biasM: classD[c] / classN[c] }] : [],
    ),
  }
}

/** Square blocks of `size` cells (whole blocks only), `NaN` where under `BLOCK_MIN_SHARE` hold a value. */
export function blockValues(
  values: ArrayLike<number>,
  width: number,
  height: number,
  size: number,
  how: 'max' | 'mean',
): Float32Array {
  const bw = Math.floor(width / size),
    bh = Math.floor(height / size)
  const out = new Float32Array(bw * bh).fill(NaN)
  const need = Math.ceil(size * size * BLOCK_MIN_SHARE)
  for (let by = 0; by < bh; by++)
    for (let bx = 0; bx < bw; bx++) {
      let count = 0,
        sum = 0,
        max = -Infinity
      for (let y = by * size; y < (by + 1) * size; y++)
        for (let x = bx * size; x < (bx + 1) * size; x++) {
          const v = values[y * width + x]
          if (!Number.isFinite(v)) continue
          count++
          sum += v
          if (v > max) max = v
        }
      if (count >= need) out[by * bw + bx] = how === 'max' ? max : sum / count
    }
  return out
}

/** Every figure for one map, from its samples on the LiDAR grid. */
export function compareWithLidar(grid: LidarGrid, sampled: Float32Array, mapCellM: number): MapComparison {
  let lidarCells = 0,
    covered = 0
  for (let i = 0; i < grid.heights.length; i++)
    if (Number.isFinite(grid.heights[i])) {
      lidarCells++
      if (Number.isFinite(sampled[i])) covered++
    }
  const size = COMPARISON_BLOCK_CELLS
  const mapBlocks = blockValues(sampled, grid.width, grid.height, size, 'mean')
  const lidarMean = blockValues(grid.heights, grid.width, grid.height, size, 'mean')
  return {
    coveredShare: lidarCells ? covered / lidarCells : 0,
    atCell: mapCellM < CELL_COMPARISON_MAX_CELL_M ? pairStats(sampled, grid.heights) : null,
    blockMax: pairStats(mapBlocks, blockValues(grid.heights, grid.width, grid.height, size, 'max')),
    blockMean: pairStats(mapBlocks, lidarMean),
    blockM: size * grid.resolution,
    difference: {
      values: mapBlocks.map((v, i) => v - lidarMean[i]),
      width: Math.floor(grid.width / size),
      height: Math.floor(grid.height / size),
    },
  }
}
