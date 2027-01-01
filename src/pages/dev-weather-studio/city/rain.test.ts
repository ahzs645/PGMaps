import { describe, expect, it } from 'vitest'
import { cityRain } from './rain'
import { CITY_CELL, CITY_N, type CityGrid } from './types'

const cells = CITY_N ** 2
const area = CITY_CELL ** 2
const middle = (CITY_N / 2) * CITY_N
const centre = middle + CITY_N / 2
function flat(): CityGrid {
  return {
    elevation: new Float32Array(cells),
    buildings: new Float32Array(cells),
    water: new Uint8Array(cells),
  }
}

describe('illustrative city rainfall', () => {
  it('limits effective losses to available water and starts dry', () => {
    const frames = cityRain(flat(), 12, 20)
    expect(frames).toHaveLength(61)
    expect(frames[0]).toMatchObject({ rainfall: 0, stored: 0, lost: 0, outflow: 0, peak: 0 })
    expect(frames[30].lost).toBeCloseTo(6000)
    expect(frames[60].lost).toBeCloseTo(12000)
    expect(frames.every((frame) => frame.peak === 0 && frame.stored === 0 && frame.outflow === 0)).toBe(true)
  })

  it('drains roof rain to adjacent cells while blocking ground flow through walls and diagonals', () => {
    const grid = flat()
    grid.water.fill(1)
    grid.water[centre] = 0
    // This one-cell courtyard gets its own rain plus 1/4 of each
    // of the four neighbouring roofs. All other rain goes to water.
    for (const i of [centre - 1, centre + 1, centre - CITY_N, centre + CITY_N]) {
      grid.water[i] = 0
      grid.buildings[i] = 8
    }
    const frames = cityRain(grid, 60, 30)
    expect(frames[1].depth[centre]).toBeCloseTo(1.5)
    expect(frames[60].depth[centre]).toBeCloseTo(90)
    expect(frames[60].stored).toBeCloseTo(0.09 * area)
    expect(frames[60].lost).toBeCloseTo(0.03 * area)
    expect(frames[60].outflow).toBeCloseTo(0.06 * (cells - 2) * area)
  })

  it('counts every drop as outflow where only water and roofs cover the grid', () => {
    const grid = flat()
    grid.buildings.fill(5)
    for (let i = 0; i < cells; i++) {
      if (((i % CITY_N) + Math.floor(i / CITY_N)) % 3 === 0) {
        grid.water[i] = 1
        grid.buildings[i] = 0
      }
    }
    const last = cityRain(grid, 60, 2)[60]
    expect(last.outflow).toBe(last.rainfall)
    expect(last.lost).toBe(0)
    expect(last.stored).toBe(0)
  })

  it('drains down a uniform slope without alternating stripes and repeats exactly', () => {
    const grid = flat()
    grid.water.fill(1)
    // A one-cell-wide sloping lane, with a roof on each side.
    grid.water.fill(0, middle - CITY_N, middle + 2 * CITY_N)
    grid.buildings.fill(5, middle - CITY_N, middle)
    grid.buildings.fill(5, middle + CITY_N, middle + 2 * CITY_N)
    for (let x = 0; x < CITY_N; x++) grid.elevation[middle + x] = -0.01 * CITY_CELL * x
    const frames = cityRain(grid, 30, 0)
    const again = cityRain(grid, 30, 0)
    expect(frames.every((frame, t) => frame.depth.every((d, i) => d === again[t].depth[i]))).toBe(true)
    const { depth } = frames[60]
    expect(depth[middle]).toBeLessThan(depth[centre])
    expect(depth[centre]).toBeLessThan(60)
    for (let i = middle + 2; i < centre; i++) expect(depth[i + 1]).toBeGreaterThan(depth[i])
  })

  it('conserves the 250 mm/h shower at every minute while water collects in a basin and drains at outlets', () => {
    const grid = flat()
    for (let i = 0; i < cells; i++) {
      const x = i % CITY_N
      const y = Math.floor(i / CITY_N)
      const mid = (CITY_N - 1) / 2
      grid.elevation[i] = 500 + 1e-5 * area * ((x - mid) ** 2 + (y - mid) ** 2)
      if (x > 15 && x < 26 && y > 15 && y < 26) grid.buildings[i] = 12
      if (x === 110) grid.water[i] = 1
    }
    const frames = cityRain(grid, 250, 15)
    for (const [minute, { depth, stored, outflow, rainfall, lost, peak }] of frames.entries()) {
      let total = 0
      let maximum = 0
      let valid = true
      for (let i = 0; i < cells; i++) {
        if (!Number.isFinite(depth[i]) || depth[i] < 0 || ((grid.water[i] || grid.buildings[i]) && depth[i] !== 0))
          valid = false
        maximum = Math.max(maximum, depth[i])
        total += depth[i]
      }
      expect(valid).toBe(true)
      expect(peak).toBe(maximum)
      expect(rainfall).toBeCloseTo((250000 * minute) / 60, 6)
      expect(rainfall).toBeCloseTo(stored + lost + outflow, 5)
      // Frame depths are rounded to float32. The volume ledger uses doubles.
      expect(stored).toBeCloseTo((total * area) / 1000, 2)
      if (minute) {
        expect(outflow).toBeGreaterThan(frames[minute - 1].outflow)
        expect(lost).toBeGreaterThan(frames[minute - 1].lost)
      }
    }
    const last = frames[60]
    expect(last.depth[centre]).toBeGreaterThan(250)
    expect(last.depth[middle]).toBeLessThan(15)
    expect(last.depth[middle + 109]).toBeLessThan(last.depth[middle + 108])
    expect(last.lost).toBeCloseTo(0.015 * (cells - 100 - CITY_N) * area, 5)
    expect(last.outflow).toBeGreaterThan(0.25 * CITY_N * area)
  }, 15000)

  it('rejects invalid rates, truncated grids and missing ground', () => {
    const grid = flat()
    expect(() => cityRain(grid, NaN, 5)).toThrow(RangeError)
    expect(() => cityRain(grid, 30, -1)).toThrow(RangeError)
    expect(() => cityRain({ ...grid, water: new Uint8Array(0) }, 30, 5)).toThrow(RangeError)
    grid.elevation[centre] = NaN
    expect(() => cityRain(grid, 30, 5)).toThrow('Missing ground elevation')
  })
})
