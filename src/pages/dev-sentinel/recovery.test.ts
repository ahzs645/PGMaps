import { describe, expect, it } from 'vitest'
import type { AreaGrid, AreaSample } from './areaImagery'
import { recovery } from './recovery'

function grid(total: number, outside = 0): AreaGrid {
  return {
    epsg: 32610,
    west: 500000,
    north: 6000000,
    width: total + outside,
    height: 1,
    resolution: 20,
    total,
    mask: new Uint8Array(total + outside).fill(1, 0, total),
    center: [-123, 54],
    corners: [
      [-123, 54],
      [-122.99, 54],
      [-122.99, 53.99],
      [-123, 53.99],
    ],
  }
}

function scene(g: AreaGrid, year: number, nbr: number): AreaSample {
  return {
    year,
    date: year + '-07-15',
    id: String(year),
    ndvi: new Float32Array(g.mask.length).fill(0.5),
    nbr: new Float32Array(g.mask.length).fill(nbr),
    clear: g.total,
    total: g.total,
    coverage: 1,
  }
}

describe('Polygon spectral recovery', () => {
  it('uses one joint footprint for both indices, ignoring pixels outside the polygon', () => {
    const g = grid(20, 3)
    const before = scene(g, 2019, 0.75)
    const after = scene(g, 2023, 0.25)
    const latest = scene(g, 2025, 0.5)
    before.nbr.fill(NaN, 0, 3)
    after.ndvi.fill(NaN, 3, 6)
    latest.nbr.fill(Infinity, 6, 8)
    // Only the centres at indices 8 through 19 are usable across all dates.
    before.ndvi.fill(0.25, 8, 14)
    latest.nbr.fill(0, 14, 20)
    const result = recovery(g, before, after, latest)
    expect(result).toEqual({ count: 12, coverage: 0.6, nbr: [0.75, 0.25, 0.25], ndvi: [0.375, 0.5, 0.5], regained: 0 })
    expect(latest.nbr[8]).toBe(0.5)
    latest.ndvi[8] = NaN
    expect(recovery(g, before, after, latest)).toBeNull()
  })

  it('requires ten common pixels, even with good coverage, and takes the odd median', () => {
    const g = grid(11)
    const before = scene(g, 2021, 0.75)
    const after = scene(g, 2023, 0.25)
    const latest = scene(g, 2025, 0.5)
    latest.nbr.fill(-1, 0, 5)
    expect(recovery(g, before, after, latest)?.regained).toBe(50)
    latest.ndvi[0] = NaN
    expect(recovery(g, before, after, latest)?.count).toBe(10)
    latest.ndvi[1] = NaN
    expect(recovery(g, before, after, latest)).toBeNull()
  })

  it('preserves further declines and overshoots, withholding the percentage for weak or reversed drops', () => {
    const g = grid(10)
    const before = scene(g, 2020, 0.75)
    const latest = (value: number) => scene(g, 2025, value)
    const after = (value: number) => scene(g, 2022, value)
    expect(recovery(g, before, after(0.25), latest(0))?.regained).toBe(-50)
    expect(recovery(g, before, after(0.25), latest(1))?.regained).toBe(150)
    for (const value of [0.6501, 0.75, 0.8]) {
      expect(recovery(g, before, after(value), latest(1))).toMatchObject({ count: 10, regained: null })
    }
    expect(recovery(g, scene(g, 2020, 0.7), after(0.6), latest(0.65))?.regained).toBeCloseTo(50, 3)
  })

  it('rejects repeated or unordered dates and inconsistent grids', () => {
    const g = grid(12)
    const a = scene(g, 2020, 0.7)
    const b = scene(g, 2023, 0.1)
    const c = scene(g, 2025, 0.3)
    expect(recovery(g, a, b, b)).toBeNull()
    expect(recovery(g, b, a, c)).toBeNull()
    expect(recovery(g, a, b, { ...c, date: b.date })).toBeNull()
    expect(recovery(g, a, b, { ...c, date: '2023-08-05', year: 2023 })).toBeNull()
    expect(recovery(g, a, b, { ...c, nbr: c.nbr.slice(1) })).toBeNull()
    expect(recovery(g, a, b, { ...c, total: 11 })).toBeNull()
  })
})
