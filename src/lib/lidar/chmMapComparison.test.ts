import { describe, expect, it } from 'vitest'
import { crsProjection, type RasterWindow } from '@/lib/rasterSources/window'
import {
  blockValues,
  compareWithLidar,
  differenceColours,
  pairStats,
  sampleOnLidarGrid,
  type LidarGrid,
} from './chmMapComparison'

/** A 40 × 30 m LiDAR grid at 1 m in NAD83(CSRS) UTM 10N, near Prince George. */
function lidarGrid(height: (col: number, row: number) => number): LidarGrid {
  const width = 40,
    rows = 30
  const heights = new Float32Array(width * rows)
  for (let r = 0; r < rows; r++) for (let c = 0; c < width; c++) heights[r * width + c] = height(c, r)
  return { epsg: 3157, bounds: [511_500, 5_971_000, 511_540, 5_971_030], resolution: 1, width, height: rows, heights }
}

describe('sampling a map on the LiDAR grid', () => {
  it('copies a map on the very same grid cell for cell', () => {
    const grid = lidarGrid(() => 0)
    const data = new Uint8Array(grid.width * grid.height).map((_, i) => i % 251)
    const window: RasterWindow = {
      epsg: 3157,
      corner: [511_500, 5_971_030],
      cell: [1, -1],
      width: grid.width,
      height: grid.height,
      data,
      nodata: null,
      overview: 0,
      sources: ['same.tif'],
    }
    expect(Array.from(sampleOnLidarGrid(grid, [window]))).toEqual(Array.from(data))
  })

  it('takes the nearest cell of a coarser Web Mercator map, and leaves no-data and outside cells missing', () => {
    const grid = lidarGrid(() => 0)
    const project = crsProjection(3857)
    const [lon, lat] = crsProjection(3157).inverse([511_500, 5_971_030]) as [number, number]
    const [x0, y0] = project.forward([lon, lat])
    // 10 m Mercator cells (about 5.9 m on the ground here), the north-west corner a cell outside.
    const window: RasterWindow = {
      epsg: 3857,
      corner: [x0 - 10, y0 + 10],
      cell: [10, -10],
      width: 4,
      height: 4,
      data: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 255]),
      nodata: 255,
      overview: 0,
      sources: ['eth.tif'],
    }
    const sampled = sampleOnLidarGrid(grid, [window])
    // The LiDAR's first cell centre lies in the window's cell (1, 1).
    expect(sampled[0]).toBe(6)
    // A cell in the window's no-data corner is missing, as is one past its east edge.
    const [nx, ny] = project.inverse([x0 + 25, y0 - 25]) as [number, number]
    const [ux, uy] = crsProjection(3157).forward([nx, ny])
    const index = Math.floor(5_971_030 - uy) * grid.width + Math.floor(ux - 511_500)
    expect(sampled[index]).toBeNaN()
    expect(sampled[grid.width - 1]).toBeNaN()
  })

  it('applies a source’s scale, offset and own no-data codes', () => {
    const grid = lidarGrid(() => 0)
    const window: RasterWindow = {
      epsg: 3157,
      corner: [511_500, 5_971_030],
      cell: [40, -30],
      width: 1,
      height: 1,
      data: new Uint16Array([200]),
      nodata: null,
      overview: 0,
      sources: ['scaled.tif'],
    }
    expect(sampleOnLidarGrid(grid, [window], { scale: 0.1, offset: 1 })[7]).toBeCloseTo(21)
    expect(sampleOnLidarGrid(grid, [window], { nodata: [200] })[7]).toBeNaN()
  })
})

describe('the figures', () => {
  it('reports bias, error, correlation and bias by LiDAR height class', () => {
    const lidar = Float32Array.from({ length: 200 }, (_, i) => i / 8)
    const map = lidar.map((h) => h * 0.5 + 2)
    const stats = pairStats(map, lidar)
    expect(stats.n).toBe(200)
    const mean = lidar.reduce((s, h) => s + (h * 0.5 + 2 - h), 0) / 200
    expect(stats.biasM).toBeCloseTo(mean, 5)
    expect(stats.r).toBeCloseTo(1, 6)
    expect(stats.byClass.map((c) => c.label)).toEqual(['0–2 m', '2–5 m', '5–15 m', '15–25 m'])
    // Short cover reads high, tall trees low: the pattern the Colab runs found in Meta CHM v2.
    expect(stats.byClass[0].biasM).toBeGreaterThan(0)
    expect(stats.byClass.at(-1)!.biasM).toBeLessThan(0)
  })

  it('gives no figures from fewer than ten pairs and never counts a missing cell', () => {
    expect(pairStats([1, 2, NaN], [1, NaN, 3])).toMatchObject({ n: 1, biasM: null, r: null })
  })

  it('keeps a block only when 90 % of its cells hold a value', () => {
    const values = new Float32Array(20 * 10).fill(4)
    values[0] = 9
    for (let i = 0; i < 11; i++) values[Math.floor(i / 10) * 20 + 10 + (i % 10)] = NaN
    const max = blockValues(values, 20, 10, 10, 'max')
    expect(max[0]).toBe(9)
    expect(max[1]).toBeNaN()
    expect(blockValues(values, 20, 10, 10, 'mean')[0]).toBeCloseTo(4.05)
  })

  it('compares a fine map cell for cell and in blocks, a coarse one only in blocks', () => {
    const grid = lidarGrid((c) => (c % 10) * 2)
    const sampled = grid.heights.map((h) => h - 1)
    const fine = compareWithLidar(grid, sampled, 0.6)
    expect(fine.coveredShare).toBe(1)
    expect(fine.atCell!.biasM).toBeCloseTo(-1)
    expect(fine.blockMean.biasM).toBeCloseTo(-1)
    expect(fine.blockMax.biasM).toBeCloseTo(9 - 1 - 18)
    expect(fine.blockM).toBe(10)
    expect(fine.difference).toMatchObject({ width: 4, height: 3 })
    expect(Array.from(fine.difference.values)).toEqual(new Array(12).fill(-1))
    expect(compareWithLidar(grid, sampled, 10).atCell).toBeNull()
  })

  it('colours a difference by its class and leaves a missing block clear', () => {
    const rgba = differenceColours([-12, 0, 2, 2.01, NaN])
    expect(Array.from(rgba.slice(0, 4))).toEqual([0x8e, 0x01, 0x52, 255])
    expect(Array.from(rgba.slice(8, 12))).toEqual(Array.from(rgba.slice(4, 8)))
    expect(rgba[12]).toBe(0xe6)
    expect(rgba[19]).toBe(0)
  })
})
