import { describe, expect, it } from 'vitest'
import { gaussianSurface } from './gaussian'
import type { Bounds } from './projection'
import type { Sample, Surface } from './spatial'

function sample(x: number, y: number, value = 1): Sample {
  return { x, y, value, index: 0 }
}

function at(grid: Surface, x: number, y: number) {
  const col = Math.round((x - grid.originX) / grid.cellSize - 0.5)
  const row = Math.round((grid.originY - y) / grid.cellSize - 0.5)
  return grid.values[row * grid.width + col]!
}

function integral(grid: Surface) {
  return (grid.values.reduce<number>((sum, value) => sum + value!, 0) * grid.cellSize ** 2) / 1e6
}

describe('linearly binned Gaussian density', () => {
  it('matches KernSmooth::bkde2D at cell centres with unequal weights and off-grid observations', () => {
    const points = [sample(0, 4000), sample(1562.5, 2034.25, 2), sample(1666.75, 2118.125, 3)]
    const grid = gaussianSurface(points, [0, 0, 6000, 4000], 100)
    expect(grid).toMatchObject({ width: 671, height: 471, originX: -355, originY: 4355, cellSize: 10 })
    // Reproduce the fixture in R (KernSmooth 2.23-26). Its y coordinates ascend.
    // xy <- rbind(c(0,4000), c(1562.5,2034.25), c(1666.75,2118.125))[c(1,2,2,3,3,3),]
    // z <- KernSmooth::bkde2D(xy, c(100,100), c(671,471), list(c(-350,6350), c(-350,4350)))
    // 6e6 * z$fhat[match(x,z$x1), match(y,z$x2)]
    for (const [x, y, density] of [
      [0, 4000, 15.93325841923734],
      [10, 3900, 9.615810290729573],
      [1560, 2030, 50.09533767375167],
      [1660, 2110, 62.30664975313562],
      [1600, 2020, 52.96435124969957],
      [1480, 1860, 5.280265754035836],
      [1810, 2210, 11.56651763722554],
      [1930, 2420, 0.01588789438018592],
      [2020, 2230, 0],
    ])
      expect(at(grid, x, y)).toBeCloseTo(density, 10)
    expect(integral(grid)).toBeCloseTo(6, 10)
  })

  it('preserves the mass and centroid of edge and co-located sites without clipping or wraparound', () => {
    const bounds: Bounds = [500000, 5900000, 505150.25, 5903210.75]
    const [w, s, e, n] = bounds
    const grid = gaussianSurface(
      [sample(w, n, 1.25), sample(e, s, 2.5), sample(e, s, 0.25), sample(w, s, 0)],
      bounds,
      100,
    )
    const { originX, originY, cellSize, width, height, values } = grid
    let momentX = 0
    let momentY = 0
    let edgeMass = 0
    values.forEach((value, i) => {
      const col = i % width
      const row = Math.floor(i / width)
      const mass = (value! * cellSize ** 2) / 1e6
      momentX += mass * (originX - w + (col + 0.5) * cellSize)
      momentY += mass * (originY - s - (row + 0.5) * cellSize)
      if (!col || !row || col === width - 1 || row === height - 1) edgeMass += mass
    })
    expect(values.every((v) => v !== null && v >= 0 && Number.isFinite(v))).toBe(true)
    expect(integral(grid)).toBeCloseTo(4, 10)
    expect(momentX / 4).toBeCloseTo(((e - w) * 2.75) / 4, 7)
    expect(momentY / 4).toBeCloseTo(((n - s) * 1.25) / 4, 7)
    expect(edgeMass).toBe(0)
    expect(at(grid, w, s)).toBe(0)
  })

  it('uses σ in metres and truncates each axis independently at 3.4σ', () => {
    const grid = gaussianSurface([sample(0, 0)], [0, 0, 6000, 0], 100)
    const peak = at(grid, 0, 0)
    expect(at(grid, 100, 0) / peak).toBeCloseTo(Math.exp(-0.5), 12)
    expect(at(grid, 100, -100) / peak).toBeCloseTo(Math.exp(-1), 12)
    expect(at(grid, -340, 340)).toBeGreaterThan(0)
    expect(at(grid, -350, 0)).toBe(0)
    const doubled = gaussianSurface([sample(0, 0)], [0, 0, 12000, 0], 200)
    expect(at(doubled, 0, 0)).toBeCloseTo(peak / 4, 12)
  })

  it('keeps a stationary, centred peak when all observations coincide', () => {
    const points = [sample(423000, 5900000, 0.5), sample(423000, 5900000, 1.5)]
    const grid = gaussianSurface(points, [423000, 5900000, 423000, 5900000], 45)
    expect(integral(grid)).toBeCloseTo(2, 10)
    expect(grid.width).toBe(grid.height)
    const peak = at(grid, 423000, 5900000)
    expect(grid.values[(grid.values.length - 1) / 2]).toBe(peak)
    expect(grid.values.every((v) => v !== null && v <= peak)).toBe(true)
    // The discretely normalized, truncated Gaussian has a slightly higher peak.
    const unboundedPeak = (2 * 1e6) / (2 * Math.PI * 45 ** 2)
    expect(peak / unboundedPeak).toBeGreaterThan(1)
    expect(peak / unboundedPeak).toBeLessThan(1.002)
  })

  it('bounds memory and integrates a dense field at the feature limit', () => {
    const points = Array.from({ length: 50_000 }, (_, i) => sample(i % 250, Math.floor(i / 250)))
    const grid = gaussianSurface(points, [0, 0, 249, 199], 40)
    expect(Math.max(grid.width, grid.height)).toBeLessThanOrEqual(720)
    expect(grid.values).toHaveLength(grid.width * grid.height)
    expect(integral(grid)).toBeCloseTo(50_000, 6)
    expect(() => gaussianSurface([...points, sample(0, 0)], [0, 0, 249, 199], 40)).toThrow('50,000')
  })

  it('rejects invalid inputs and under-resolved bins before allocating the surface', () => {
    const bounds: Bounds = [0, 0, 10000, 10000]
    for (const h of [0, -1, Infinity, NaN])
      expect(() => gaussianSurface([sample(0, 0)], bounds, h)).toThrow('bandwidth')
    expect(() => gaussianSurface([sample(0, 0)], bounds, 1)).toThrow('5 cells')
    expect(() => gaussianSurface([sample(0, 0)], [1, 1, 0, 0], 500)).toThrow('bounds')
    expect(() => gaussianSurface([sample(10001, 0)], bounds, 500)).toThrow('inside')
    expect(() => gaussianSurface([sample(NaN, 0)], bounds, 500)).toThrow('inside')
    for (const weight of [-1, Infinity, NaN])
      expect(() => gaussianSurface([sample(0, 0, weight)], bounds, 500)).toThrow('non-negative')
    expect(() => gaussianSurface([sample(0, 0, 0)], bounds, 500)).toThrow('positive weight')
    const extreme = sample(0, 0, Number.MAX_VALUE)
    expect(() => gaussianSurface([extreme, extreme], bounds, 500)).toThrow('overflow')
  })
})
