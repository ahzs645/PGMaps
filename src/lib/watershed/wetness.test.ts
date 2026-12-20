import { describe, expect, it } from 'vitest'
import type { SurfaceGrid } from './surfaceGrid'
import { hornSlope, MIN_TAN_SLOPE, screenWetness, wetnessIndex } from './wetness'

function grid(width: number, height: number, cellM: number, z: (row: number, col: number) => number): SurfaceGrid {
  const values = new Float64Array(width * height)
  for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) values[r * width + c] = z(r, c)
  return { origin: [0, 0], cellM, width, height, values }
}

describe('topographic wetness index', () => {
  it('reproduces ln((r + 1) · cell / s) on a plane draining south', () => {
    const s = 0.05,
      cellM = 2
    const plane = grid(6, 20, cellM, (r) => 100 - r * cellM * s)
    const wet = wetnessIndex(plane)
    for (let r = 0; r < 20; r++)
      for (let c = 0; c < 6; c++) {
        const i = r * 6 + c
        expect(wet.slope[i]).toBeCloseTo(s, 12)
        expect(wet.sca[i]).toBeCloseTo((r + 1) * cellM, 9)
        expect(wet.twi[i]).toBeCloseTo(Math.log(((r + 1) * cellM) / s), 9)
      }
  })

  it('gives Horn slope of an oblique plane, edges included', () => {
    const slope = hornSlope(grid(5, 5, 1, (r, c) => 3 * c - 4 * r))
    for (const v of slope) expect(v).toBeCloseTo(5, 12)
  })

  it('floors tan β on flats and leaves missing cells NaN', () => {
    const flat = grid(4, 4, 1, (r, c) => (r === 0 && c === 0 ? NaN : 10))
    const wet = wetnessIndex(flat)
    expect(Number.isNaN(wet.twi[0])).toBe(true)
    for (let i = 1; i < 16; i++) expect(wet.twi[i]).toBeCloseTo(Math.log(wet.sca[i] / MIN_TAN_SLOPE), 9)
  })
})

describe('wetness screen along a road', () => {
  // A V valley along column 20 falling south: the thalweg collects every cell upslope of it.
  const valley = grid(41, 40, 5, (r, c) => 200 - r * 5 * 0.02 + Math.abs(c - 20) * 5 * 0.1)
  const wet = wetnessIndex(valley)

  it('flags the stretch where a contour road crosses the valley floor', () => {
    const y = -30 * 5 // row 30
    const { stations, stretches, lengthM } = screenWetness(wet, [
      [0, y],
      [200, y],
    ])
    expect(lengthM).toBe(200)
    expect(stations).toHaveLength(21)
    expect(stretches).toHaveLength(1)
    const [stretch] = stretches
    expect(stretch.fromChainage).toBeLessThanOrEqual(100)
    expect(stretch.toChainage).toBeGreaterThanOrEqual(100)
    expect(stretch.toChainage - stretch.fromChainage).toBeLessThanOrEqual(40)
    expect(stretch.maxTwi).toBeGreaterThanOrEqual(Math.max(...wet.twi.slice(30 * 41, 31 * 41)))
    expect(stretch.rank).toBeGreaterThanOrEqual(0.9)
    expect(stations[0].flagged).toBe(false)
  })

  it('keeps a ridge-top road clear and reports stations off the grid as empty', () => {
    const { stretches, stations } = screenWetness(wet, [
      [0, -20],
      [0, -180],
    ])
    expect(stretches).toEqual([])
    const off = screenWetness(wet, [
      [-500, 0],
      [-400, 0],
    ])
    expect(off.stations.every((s) => s.maxTwi === null && !s.flagged)).toBe(true)
    expect(stations.every((s) => s.rank !== null && s.rank < 0.9)).toBe(true)
  })
})
