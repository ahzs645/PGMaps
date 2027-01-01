import { describe, expect, it } from 'vitest'
import type { Cloud } from '../cloud'
import { selectedGrid } from '../sceneData'
import { bandAt, columnAt, plotColumn } from './column'

const positions = new Float32Array([
  0.1, 0.1, -0.01, 0.1, 0.1, 0, 0.1, 0.1, 0.499, 0.1, 0.1, 0.5, 0.2, 0.2, 2.5, 0.5, 0.1, 0.1, 0.2, 0.2, 2.8, 0.2, 0.2,
  1.9, 0.5, 0.1, -0.1, 0.1, 0.1, 4,
])
// Row 9 would otherwise extend this column. The first two selected rows are unrelated in source order.
const rows = new Uint32Array([8, 6, 3, 0, 7, 4, 1, 2, 5])
const cloud = { positions } as Cloud
function profile(dimensions: 2 | 3) {
  const grid = selectedGrid(cloud, rows, 0.5, dimensions)
  return columnAt(grid, positions, rows, 0.25, 0.25, 0.5)
}
describe('filtered XY columns', () => {
  it('preserves filtered order and exact half-open bands, excluding only the below-origin return in this voxel column', () => {
    const c = profile(3)
    expect(c.total).toBe(6)
    expect(c.excludedBelow).toBe(1)
    expect(c.peak).toBe(2)
    expect(c.maxZ).toBeCloseTo(2.8)
    expect(c.bands.map((b) => [b.level, b.count, b.cell, rows[b.first]])).toEqual([
      [0, 2, 3, 1],
      [1, 1, 1, 3],
      [3, 1, 2, 7],
      [5, 2, 0, 6],
    ])
    expect(bandAt(c.bands, 3)).toBe(2)
    expect(bandAt(c.bands, 2)).toBeNull()
  })
  it('retains negative residuals and all individually occupied bands in a surface cell', () => {
    const c = profile(2)
    expect(c.total).toBe(7)
    expect(c.excludedBelow).toBe(0)
    expect(c.bands.map((b) => b.level)).toEqual([-1, 0, 1, 3, 5])
    expect(c.bands.reduce((sum, b) => sum + b.count, 0)).toBe(c.total)
    expect(new Set(c.bands.map((b) => b.cell)).size).toBe(1)
    expect(rows[c.bands[0].first]).toBe(0)
  })
  it('does not manufacture observations at a gap, a neighbour, or a nonfinite sample', () => {
    const xyz = new Float32Array([-0.01, 0, 0, 0, 0.02, -1, 0.2, 0.2, NaN, 0.1, NaN, -1])
    const all = new Uint32Array([0, 1, 2, 3])
    const g = selectedGrid({ positions: xyz } as Cloud, all, 0.5, 3)
    const gap = columnAt(g, xyz, all, 0.25, 0.25, 0.5)
    expect(gap.total).toBe(0)
    expect(gap.bands).toEqual([])
    expect(gap.excludedBelow).toBe(1)
    expect(columnAt(g, xyz, all, -0.25, 0.25, 0.5).total).toBe(1)
  })
  it('hits bars with the lower bin edge included, leaving unsampled gaps unselectable', () => {
    const c = profile(3)
    const chart = plotColumn(c.bands, 120)
    expect([chart.low, chart.high, chart.step]).toEqual([0, 6, 20])
    expect(chart.hit(0)).toBe(3)
    expect(chart.hit(20)).toBe(3)
    expect(chart.hit(21)).toBeNull()
    expect(chart.hit(110)).toBe(0)
    expect(chart.hit(121)).toBeNull()
    c.bands.forEach((b, i) => expect(chart.hit(chart.center(b.level))).toBe(i))
  })
  it('bounds the chart by pixel height for dense or widely separated records without summing unrelated counts', () => {
    const bands = Array.from({ length: 5000 }, (_, i) => ({
      level: i === 4999 ? 1000000 : i,
      count: i === 2 ? 10 : 1,
      first: i,
      cell: i,
    }))
    const chart = plotColumn(bands, 120)
    expect(chart.compressed).toBe(true)
    expect(chart.indices.length).toBeLessThanOrEqual(120)
    expect(chart.hit(chart.center(2))).toBe(2)
    // Thousands of levels share this subpixel. Pointer hits select the one actually drawn.
    expect(chart.hit(chart.center(4998))).toBe(2)
    expect(chart.hit(chart.center(1000000))).toBe(4999)
    expect(chart.hit(chart.center(500000))).toBeNull()
    expect(bandAt(bands, 4000)).toBe(4000)
    expect(bands[2].count).toBe(10)
  })
})
