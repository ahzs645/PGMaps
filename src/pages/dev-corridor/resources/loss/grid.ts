import { lngLatToMercator, mercatorToLngLat } from '@pgmaps/geo-toolkit/terrain'
import { unzlibSync } from 'fflate'
import { fromBase64 } from '@/lib/bytes'
import { hexRgb, styleColor } from '@/lib/rasterSources/style'
import type { RasterStyle } from '@/lib/rasterSources/types'
import type { Point } from '../model'

export type Summary = { landHa: number; canopyHa: number; lossHa: number[] }
export type Archive = Summary & {
  x: number
  y: number
  size: number
  width: number
  height: number
  cells: string
}
export type Grid = Omit<Archive, 'cells'> & {
  cover: Uint8Array
  offsets: Uint32Array
  years: Uint8Array
  amounts: Uint8Array
}

export const baseline = '#359875'
const ramp: RasterStyle = {
  kind: 'ramp',
  min: 2001,
  max: 2025,
  colors: ['#437ed9', '#53bfe9', '#89d3c8', '#ffe59b', '#ff9148'],
}
export const years = Array.from({ length: 25 }, (_, i) => 2001 + i)
export const inks = years.map((year) => styleColor(ramp, year)!)
const rgba = [baseline, ...inks].map(hexRgb)
const peakInk = [248, 252, 255]

/** Same year palette at both scales. A white pixel is a loss in the selected year. */
export function localStyle(through: number): RasterStyle {
  return {
    kind: 'classes',
    classes: years
      .filter((year) => year <= through)
      .map((year) => ({
        min: year - 1,
        max: year,
        label: String(year),
        color: year === through ? '#f8fcff' : inks[year - 2001],
      })),
  }
}

/** The independent hectare series comes from native pixels. The 0.5-point
 * values in the map are only for colour and local readings, never totals. */
export function decode({ cells, ...info }: Archive): Grid {
  const { width, height, size, landHa, canopyHa, lossHa } = info
  if (
    !(
      width === 1160 &&
      height === 940 &&
      size === 1 / 16384 &&
      Number.isFinite(info.x) &&
      Number.isFinite(info.y) &&
      landHa >= canopyHa &&
      lossHa.length === 25 &&
      lossHa.every((v) => Number.isFinite(v) && v >= 0) &&
      canopyHa >= lossHa.reduce((a, b) => a + b, 0)
    )
  )
    throw new Error('Invalid Hansen overview')
  const bytes = unzlibSync(fromBase64(cells))
  const n = width * height
  const cover = bytes.subarray(0, n)
  const offsets = new Uint32Array(n + 1)
  for (let i = 0; i < n; i++) offsets[i + 1] = offsets[i] + bytes[n + i]
  const count = offsets[n]
  if (bytes.length !== 2 * (n + count)) throw new Error('Incomplete Hansen overview')
  const dates = bytes.subarray(n * 2, n * 2 + count)
  const amounts = bytes.subarray(n * 2 + count)
  for (let i = 0; i < n; i++) {
    let prev = 0,
      total = 0
    for (let j = offsets[i]; j < offsets[i + 1]; j++) {
      if (dates[j] <= prev || dates[j] > 25 || !amounts[j]) throw new Error('Invalid loss date or count')
      prev = dates[j]
      total += amounts[j]
    }
    if (cover[i] > 201 || total > Math.max(0, cover[i] - 1)) throw new Error('Loss exceeds canopy')
  }
  return { ...info, cover, offsets, years: dates, amounts }
}

export function bounds({ x, y, size, width, height }: Grid): [Point, Point, Point, Point] {
  const east = x + width * size
  const south = y + height * size
  return [mercatorToLngLat(x, y), mercatorToLngLat(east, y), mercatorToLngLat(east, south), mercatorToLngLat(x, south)]
}
export function position(grid: Grid, point: Point): Point {
  const [x, y] = lngLatToMercator(...point)
  return [(x - grid.x) / grid.size, (y - grid.y) / grid.size]
}

/** Keep ties at the earlier date. Pack the result to avoid an allocation per map cell. */
function losses(grid: Grid, i: number, year: number) {
  let strongest = 0,
    peak = 0,
    total = 0
  for (let j = grid.offsets[i]; j < grid.offsets[i + 1]; j++) {
    const date = 2000 + grid.years[j]
    if (date > year) break
    const amount = grid.amounts[j]
    total += amount
    if (amount > strongest) {
      strongest = amount
      peak = grid.years[j]
    }
  }
  return (total << 8) | peak
}

export function sample(grid: Grid, point: Point, year: number) {
  const [x, y] = position(grid, point)
  if (x < 0 || x >= grid.width || y < 0 || y >= grid.height) return null
  const i = Math.floor(y) * grid.width + Math.floor(x)
  if (!grid.cover[i]) return null
  const v = losses(grid, i, year)
  const peak = v & 255
  return {
    cover: (grid.cover[i] - 1) / 2,
    loss: (v >> 8) / 2,
    peak: peak ? 2000 + peak : null,
    km: grid.size * 40075 * Math.cos((point[1] * Math.PI) / 180),
  }
}

export function colours(grid: Grid, year: number) {
  const data = new Uint8ClampedArray(grid.cover.length * 4)
  for (let i = 0; i < grid.cover.length; i++) {
    const cover = grid.cover[i] - 1
    if (cover <= 0) continue
    const v = losses(grid, i, year)
    const peak = v & 255
    const color = peak && peak + 2000 === year ? peakInk : rgba[peak]
    data[4 * i] = color[0]
    data[4 * i + 1] = color[1]
    data[4 * i + 2] = color[2]
    // Nonlinear contrast preserves small changes at province scale.
    data[4 * i + 3] = peak ? Math.min(255, 58 + 225 * Math.sqrt((v >> 8) / 150)) : 30 + 0.57 * cover
  }
  return data
}

export const peakYear = ({ lossHa }: Summary) => 2001 + lossHa.indexOf(Math.max(...lossHa))
export const lostThrough = ({ lossHa }: Summary, year: number) =>
  lossHa.slice(0, Math.max(0, year - 2000)).reduce((sum, ha) => sum + ha, 0)
