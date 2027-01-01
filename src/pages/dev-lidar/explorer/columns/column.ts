import type { PointGrid } from '@pgmaps/geo-toolkit/grids'

export interface HeightBand {
  level: number
  count: number
}

export interface ColumnBand extends HeightBand {
  /** Raw grid index, independent of the rendering minimum and draw order. */
  cell: number
  /** Position in selection.rows of the first return in this height band. */
  first: number
}

export interface Column {
  bands: ColumnBand[]
  total: number
  maxZ: number
  peak: number
  excludedBelow: number
}

/** Reuse the existing XY assignments. Keep only occupied height bands, including negative surface residuals. */
export function columnAt(
  grid: PointGrid,
  positions: Float32Array,
  rows: Uint32Array,
  x: number,
  y: number,
  size: number,
): Column {
  const byHeight = new Map<number, ColumnBand>()
  let total = 0,
    peak = 0,
    maxZ = -Infinity,
    excludedBelow = 0
  const ix = Math.floor(x / size),
    iy = Math.floor(y / size)
  for (let i = 0; i < rows.length; i++) {
    const cell = grid.assignments[i]
    if (cell < 0) {
      // A below-origin voxel has no cell index. Count it only if its finite XY falls in this column.
      const k = rows[i] * 3
      const z = positions[k + 2]
      if (
        z < 0 &&
        Number.isFinite(z) &&
        Math.floor(positions[k] / size) === ix &&
        Math.floor(positions[k + 1] / size) === iy
      )
        excludedBelow++
      continue
    }
    if (grid.centers[cell * 3] !== x || grid.centers[cell * 3 + 1] !== y) continue
    const z = positions[rows[i] * 3 + 2]
    const level = Math.floor(z / size)
    let band = byHeight.get(level)
    if (!band) {
      band = { level, count: 0, first: i, cell }
      byHeight.set(level, band)
    }
    band.count++
    total++
    peak = Math.max(peak, band.count)
    maxZ = Math.max(maxZ, z)
  }
  return { bands: Array.from(byHeight.values()).sort((a, b) => a.level - b.level), total, maxZ, peak, excludedBelow }
}

/** Hit-test the actual occupied intervals only. A blank interval has no sample to select. */
export function bandAt(bands: HeightBand[], level: number): number | null {
  let left = 0,
    right = bands.length - 1
  while (left <= right) {
    const mid = (left + right) >>> 1
    if (bands[mid].level === level) return mid
    if (bands[mid].level < level) left = mid + 1
    else right = mid - 1
  }
  return null
}

/** If the column is taller than the display, draw the strongest individual bar at each pixel.
 * Never add multiple bands together. Keyboard stepping still visits every original interval.
 */
export function plotColumn(bands: HeightBand[], height: number) {
  const low = bands[0].level
  const high = bands[bands.length - 1].level + 1
  const step = height / (high - low)
  const center = (level: number) => (high - level - 0.5) * step
  const atPixel = new Map<number, number>()
  for (let i = 0; i < bands.length; i++) {
    const key = Math.floor(center(bands[i].level))
    const other = atPixel.get(key)
    if (other === undefined || bands[i].count > bands[other].count) atPixel.set(key, i)
  }
  function hit(y: number) {
    if (y < 0 || y > height) return null
    if (step < 1) return atPixel.get(Math.min(height - 1, Math.floor(y))) ?? null
    return bandAt(bands, Math.max(low, Math.min(high - 1, Math.floor(high - y / step))))
  }
  return {
    low,
    high,
    step,
    center,
    hit,
    indices: Array.from(atPixel.values()),
    compressed: atPixel.size < bands.length,
  }
}
