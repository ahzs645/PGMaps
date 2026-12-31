import { describe, expect, it } from 'vitest'
import { CITY_CELL, CITY_N as N, CITY_SPAN, type CityGrid } from './types'
import { cityWind, sampleWind, type CityWind } from './wind'

function grid(solid: (column: number, row: number) => boolean = () => false): CityGrid {
  return {
    elevation: new Float32Array(N * N),
    water: new Uint8Array(N * N),
    buildings: Float32Array.from({ length: N * N }, (_, i) => (solid(i % N, Math.floor(i / N)) ? 20 : 0)),
  }
}

// Tests work in cell-centre coordinates, with north at the top.
const at = (wind: CityWind, x: number, y: number) =>
  sampleWind(wind, (x - (N - 1) / 2) * CITY_CELL, ((N - 1) / 2 - y) * CITY_CELL)
const speed = (wind: CityWind, x: number, y: number) => Math.hypot(...at(wind, x, y))

describe('street-level potential flow', () => {
  it('blows away from the specified bearing with unit speed throughout an open domain', () => {
    const open = grid()
    for (const [from, u, v] of [
      [0, 0, -1],
      [90, -1, 0],
      [180, 0, 1],
      [-90, 1, 0],
      [405, -Math.SQRT1_2, -Math.SQRT1_2],
    ]) {
      const wind = cityWind(open, from)
      expect(wind.east).toHaveLength(N * N)
      expect(wind.north).toHaveLength(N * N)
      expect(wind.east.every((value) => Math.abs(value - u) < 1e-6)).toBe(true)
      expect(wind.north.every((value) => Math.abs(value - v) < 1e-6)).toBe(true)
      for (const p of [-CITY_SPAN / 2, 0, CITY_SPAN / 2]) {
        const [east, north] = sampleWind(wind, p, -p)
        expect(east).toBeCloseTo(u, 6)
        expect(north).toBeCloseTo(v, 6)
      }
    }
  })

  it('splits around the upwind facade, accelerates alongside it and respects reflection symmetry', () => {
    const city = grid((x, y) => x >= 52 && x < 76 && y >= 40 && y < 88)
    const wind = cityWind(city, 270)
    expect(at(wind, 45, 48)[1]).toBeGreaterThan(0.4)
    expect(at(wind, 45, 79)[1]).toBeCloseTo(-at(wind, 45, 48)[1], 4)
    expect(speed(wind, 50, 64)).toBeLessThan(0.1)
    expect(speed(wind, 54, 36)).toBeGreaterThan(1.5)
    expect(at(wind, 51.5 - 1e-6, 51)[0]).toBeCloseTo(0, 5)
    expect(at(wind, 51.5 - 1e-6, 51)[1]).toBeGreaterThan(0.3)
    expect(at(wind, 52, 51)).toEqual([0, 0])
    expect(city.buildings[51 * N + 52]).toBe(20)
  })

  it('accelerates through a gap and caps the sharpest single-cell jet at 3×', () => {
    const gap = cityWind(
      grid((x, y) => x >= 52 && x < 76 && y >= 35 && y < 93 && (y < 61 || y > 66)),
      270,
    )
    expect(at(gap, 63.5, 63.5)[0]).toBeGreaterThan(2)
    expect(at(gap, 63.5, 63.5)[1]).toBeCloseTo(0, 4)
    const slit = cityWind(
      grid((x, y) => x === 64 && y !== 64),
      270,
    )
    expect(speed(slit, 64, 64)).toBeCloseTo(3, 5)
    expect(slit.east.every((u, i) => Math.hypot(u, slit.north[i]) <= 3.000001)).toBe(true)
  })

  it('does not leak through a one-cell wall, its corners, or a diagonal-only entrance', () => {
    const wind = cityWind(
      grid(
        (x, y) =>
          x === 64 ||
          y === 64 ||
          ((x === 57 || y === 57) && x >= 57 && y >= 57 && x < 65 && y < 65 && !(x === 57 && y === 57)),
      ),
      225,
    )
    let normal = 0
    for (let s = 0; s < N - 1; s += 0.125) {
      for (const edge of [63.5 - 1e-6, 64.5 + 1e-6])
        normal = Math.max(normal, Math.abs(at(wind, edge, s)[0]), Math.abs(at(wind, s, edge)[1]))
      expect(speed(wind, 64.49, s) + speed(wind, s, 63.51)).toBe(0)
    }
    expect(normal).toBeLessThan(1e-5)
    expect(speed(wind, 60, 60)).toBe(0)
    expect(speed(wind, 57.5, 57.5)).toBe(0)
  })

  it('keeps sealed and dead-end streets still, but lets a through street carry flow', () => {
    const blind = grid((x, y) => !(y === 64 && x < N - 1))
    const trapped = cityWind(blind, 270)
    expect(trapped.east.every((v) => v === 0)).toBe(true)
    expect(trapped.north.every((v) => v === 0)).toBe(true)
    blind.buildings[64 * N + N - 1] = 0
    const through = cityWind(blind, 270)
    expect(at(through, 64, 64)[0]).toBeCloseTo(1, 5)
    expect(at(through, 64, 64.49)[0]).toBeCloseTo(1, 5)
    expect(speed(through, 64, 65)).toBe(0)
  })

  it('handles all buildings and unavailable bearings without non-finite speeds', () => {
    for (const wind of [
      cityWind(
        grid(() => true),
        10,
      ),
      cityWind(grid(), NaN),
      cityWind(grid(), Infinity),
    ]) {
      expect(wind.east.every((v) => v === 0)).toBe(true)
      expect(wind.north.every((v) => v === 0)).toBe(true)
    }
  })

  it('replays identical masks deterministically and reverses direction cleanly', () => {
    const site = grid((x, y) => x % 16 < 12 && y % 16 < 12)
    const a = cityWind(site, 225)
    site.buildings.set(site.buildings.map((h) => h * 3))
    site.elevation.fill(240)
    const b = cityWind(site, 585)
    const c = cityWind(site, 45)
    expect(a.east.every((v, i) => v === b.east[i] && Math.abs(v + c.east[i]) < 1e-5)).toBe(true)
    expect(a.north.every((v, i) => v === b.north[i] && Math.abs(v + c.north[i]) < 1e-5)).toBe(true)
  })

  it('samples arbitrary positions bilinearly within open air and returns zero outside', () => {
    const wind: CityWind = {
      east: Float32Array.from({ length: N * N }, (_, i) => 1 + (i % N)),
      north: Float32Array.from({ length: N * N }, (_, i) => 1 + Math.floor(i / N)),
    }
    expect(at(wind, 22.125, 60.375)).toEqual([23.125, 61.375])
    expect(at(wind, 22.8, 60.9)[1]).toBeCloseTo(61.9)
    expect(at(wind, 32, 45)).toEqual([33, 46])
    expect(sampleWind(wind, -500, 500)).toEqual([1, 1])
    expect(sampleWind(wind, 500, -500)).toEqual([N, N])
    for (const x of [Infinity, NaN, -500.01, 500.01]) expect(sampleWind(wind, x, 0)).toEqual([0, 0])
  })
})
