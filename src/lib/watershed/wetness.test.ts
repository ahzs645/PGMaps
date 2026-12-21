import { describe, expect, it } from 'vitest'
import type { Coordinate, SurfaceGrid } from './surfaceGrid'
import { hornSlope, MIN_TAN_SLOPE, screenWetness, wetnessIndex, type WetnessGrid } from './wetness'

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

/** Seeded uniform [0, 1) (mulberry32), so the statistical checks below are fixed numbers, not flaky. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A wetness grid whose TWI is i.i.d. noise: no cell is wetter than another for any reason. */
function noiseWetness(width: number, height: number, cellM: number, seed: number): WetnessGrid {
  const g = grid(width, height, cellM, () => 0)
  const next = random(seed),
    twi = new Float64Array(width * height)
  for (let i = 0; i < twi.length; i++) twi[i] = next() * 10
  return { grid: g, twi, slope: new Float64Array(twi.length), sca: new Float64Array(twi.length) }
}

describe('wetness screen ranks like against like', () => {
  // 300 × 300 cells of 2 m, a 15 m buffer (~177 cells a station). Roads run along rows of cell centres
  // (and, second test, between them), stations 40 m apart so their discs never overlap: each station
  // is an independent draw, flagged with probability 0.1 at percentile 0.9 when the rank compares a
  // buffered maximum with buffered maxima. Ranking that maximum of ~177 cells against single cells
  // flags it with probability 1 − 0.9^177 ≈ 1.
  const wet = noiseWetness(300, 300, 2, 7)
  const roads = (offset: number) =>
    Array.from({ length: 30 }, (_, k): Coordinate[] => {
      const y = -(15 + k * 9) * 2 - offset
      return [
        [20 + offset, y],
        [580 + offset, y],
      ]
    })
  const share = (offset: number) => {
    let flagged = 0,
      total = 0
    for (const line of roads(offset)) {
      const { stations } = screenWetness(wet, line, { stepM: 40 })
      total += stations.length
      flagged += stations.filter((s) => s.flagged).length
    }
    return { flagged, total }
  }

  it('flags about 10% of stations on noise terrain at percentile 0.9', () => {
    const { flagged, total } = share(0)
    expect(total).toBe(30 * 15)
    // Binomial(450, 0.1): mean 45, sd 6.4. ±0.05 (±22 stations) is 3.5 sd either way.
    expect(flagged / total).toBeGreaterThan(0.05)
    expect(flagged / total).toBeLessThan(0.15)
  })

  it('stays near 10% for stations between cell centres', () => {
    const { flagged, total } = share(0.7)
    // A station off a cell centre takes a disc of a slightly different cell count; same tolerance.
    expect(flagged / total).toBeGreaterThan(0.05)
    expect(flagged / total).toBeLessThan(0.15)
  })

  it('still flags a wet hollow crossing a road on rough terrain', () => {
    // A gentle slope with half a metre of random roughness, and a shallow hollow (a 4 m deep
    // Gaussian trough along x = 200) running downslope across the road at row 60.
    const next = random(11)
    const rough = grid(
      100,
      100,
      4,
      (r, c) => 300 - r * 4 * 0.03 - 4 * Math.exp(-(((c - 50) * 4) ** 2) / (2 * 20 ** 2)) + next() * 0.5,
    )
    const screen = screenWetness(wetnessIndex(rough), [
      [20, -240],
      [380, -240],
    ])
    const hit = screen.stretches.find((s) => s.fromChainage <= 180 && s.toChainage >= 180)
    expect(hit).toBeDefined()
    // Off the hollow (more than 40 m from its axis) the rough slope flags few stations.
    const off = screen.stations.filter((s) => Math.abs(s.coordinate[0] - 200) > 40)
    expect(off.filter((s) => s.flagged).length / off.length).toBeLessThan(0.2)
  })
})
