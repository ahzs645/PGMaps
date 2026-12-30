import { describe, expect, it } from 'vitest'
import { cellAt, cityGrid, groundAt, inFootprint } from './grid'
import { CITY_CELL, CITY_N, CITY_SPAN, type CityPoint, type CitySite, type CityTerrain } from './types'

const half = CITY_SPAN / 2
const count = CITY_N * CITY_N
const stride = CITY_N + 1
const centre = (col: number, row: number): CityPoint => [(col + 0.5) * CITY_CELL - half, half - (row + 0.5) * CITY_CELL]
const box = (west: number, south: number, east: number, north: number): CityPoint[] => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
]
function makeSite(): CitySite {
  const terrain: CityTerrain = {
    credit: 'fixture',
    resolution: CITY_CELL,
    elevation: Float32Array.from({ length: stride ** 2 }, (_, i) => (i % stride) - 2 * Math.floor(i / stride)),
  }
  return {
    location: { name: 'Test', lng: 0, lat: 0 },
    terrain,
    features: { buildings: [], water: [], parks: [], roads: [], credit: 'fixture' },
  }
}

describe('City grid coordinates', () => {
  it('includes the entire boundary and assigns interior grid lines south and east', () => {
    expect(cellAt(-half, half)).toBe(0)
    expect(cellAt(half, half)).toBe(CITY_N - 1)
    expect(cellAt(-half, -half)).toBe(count - CITY_N)
    expect(cellAt(half, -half)).toBe(count - 1)
    expect(cellAt(0, 0)).toBe((count + CITY_N) / 2)
    expect(cellAt(-0.001, 0.001)).toBe((count - CITY_N) / 2 - 1)
    for (let i = 0; i < count; i++) {
      if (cellAt(...centre(i % CITY_N, Math.floor(i / CITY_N))) !== i) throw new Error('Unexpected cell ' + i)
    }
  })
  it('rejects outside and non-finite coordinates', () => {
    for (const value of [NaN, Infinity, -Infinity, half + 0.01, -half - 0.01]) {
      expect(cellAt(value, 0)).toBe(-1)
      expect(cellAt(0, value)).toBe(-1)
    }
  })
  it('interpolates all four terrain nodes, including at the final row and column', () => {
    const { terrain } = makeSite()
    terrain.elevation[stride + 1] = 15
    // The first cell has values 0, 1, -2, 15.
    expect(groundAt(terrain, -half + CITY_CELL / 4, half - (3 * CITY_CELL) / 4)).toBe(1.75)
    expect(groundAt(terrain, half, -half)).toBe(-CITY_N)
    expect(groundAt(terrain, half + 10, half - CITY_CELL / 4)).toBe(CITY_N - 0.5)
    expect(groundAt(terrain, -half - 1, -half - 1)).toBe(-2 * CITY_N)
    expect(groundAt(terrain, 0, Infinity)).toBeNaN()
  })
  it('preserves missing terrain without poisoning zero-weight samples', () => {
    const site = makeSite()
    site.terrain.elevation[1] = NaN
    expect(groundAt(site.terrain, -half, half)).toBe(0)
    expect(groundAt(site.terrain, -half, half - CITY_CELL / 2)).toBe(-1)
    expect(groundAt(site.terrain, ...centre(0, 0))).toBeNaN()
    expect(cityGrid(site).elevation[0]).toBeNaN()
  })
  it('uses the cell centres of a node-based terrain in north-first order', () => {
    const site = makeSite()
    const grid = cityGrid(site)
    expect(grid.elevation).toHaveLength(count)
    for (const i of [0, 11, CITY_N, 5 * CITY_N + 32, count - 1]) {
      const row = Math.floor(i / CITY_N)
      const col = i % CITY_N
      expect(grid.elevation[i]).toBe(col - 2 * row - 0.5)
      expect(grid.elevation[i]).toBe(groundAt(site.terrain, ...centre(col, row)))
    }
  })
})

describe('City footprint coverage', () => {
  it('accepts either winding and repeated end points, includes edges and excludes hole interiors', () => {
    const outer = box(-20, -20, 20, 20)
    outer.push(outer[0])
    const hole = box(-8, -8, 8, 8)
    for (const ring of [hole, [...hole].reverse()]) {
      const shape = [outer, ring]
      expect(inFootprint(shape, 0, 0)).toBe(false)
      expect(inFootprint(shape, 8, 1)).toBe(true)
      expect(inFootprint(shape, 0, 8)).toBe(true)
      expect(inFootprint(shape, 20, 20)).toBe(true)
      expect(inFootprint(shape, 19, 0)).toBe(true)
      expect(inFootprint(shape, 24, 5)).toBe(false)
      expect(inFootprint(shape, NaN, 0)).toBe(false)
    }
    expect(inFootprint([], 0, 0)).toBe(false)
    expect(
      inFootprint(
        [
          [
            [0, 0],
            [1, 1],
            [0, 0],
          ],
        ],
        0,
        0,
      ),
    ).toBe(false)
  })
  it('handles oblique edges and top vertices on sample rows', () => {
    const shape = [[centre(5, 0), centre(0, 5), centre(10, 5)]]
    const site = makeSite()
    site.features.water.push(shape)
    const { water } = cityGrid(site)
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 12; col++) {
        const hit = row <= 5 && Math.abs(col - 5) <= row
        expect(inFootprint(shape, ...centre(col, row))).toBe(hit)
        expect(water[row * CITY_N + col]).toBe(Number(hit))
      }
    }
  })
  it('ignores collapsed inner rings but never promotes holes to the exterior', () => {
    const site = makeSite()
    const outer = box(-80, -80, 80, 80)
    const collapsed = box(-30, -30, -30, 30)
    const holes = [box(-15, -15, 15, 15), box(25, 25, 55, 55).reverse()]
    const shape = [outer, collapsed, ...holes]
    site.features.water.push(shape)
    const { water } = cityGrid(site)
    expect(inFootprint([collapsed, outer], 0, 0)).toBe(false)
    expect(inFootprint(shape, -40, 40)).toBe(true)
    expect(water[cellAt(-40, 40)]).toBe(1)
    expect(water[cellAt(0, 0)]).toBe(0)
    expect(water[cellAt(40, 40)]).toBe(0)
  })
  it('clips the patch, preserves courtyards and keeps maximum roof heights independent of water', () => {
    const site = makeSite()
    const block = [box(-50, -50, 50, 50), box(-10, -10, 10, 10)]
    site.features.buildings.push(
      { rings: block, height: 42, estimated: false },
      { rings: [box(20, 20, 60, 60)], height: 15, estimated: true },
      { rings: [box(-16, -16, 16, 16)], height: NaN, estimated: false },
    )
    site.features.water.push([box(-600, -600, 600, 600), box(-10, -10, 10, 10)])
    const { buildings, water } = cityGrid(site)
    expect(buildings[cellAt(0, 0)]).toBe(0)
    expect(buildings[cellAt(-20, -20)]).toBe(42)
    expect(buildings[cellAt(30, 30)]).toBe(42)
    expect(buildings[cellAt(55, 55)]).toBe(15)
    expect(water[cellAt(30, 30)]).toBe(1)
    expect(water.reduce((sum, value) => sum + value, 0)).toBe(count - 4)
  })
  it('assigns one representative cell to small roofs only, including at the boundary', () => {
    const site = makeSite()
    const tiny = [box(1, 1, 2, 2)]
    site.features.buildings.push(
      { rings: tiny, height: 10, estimated: true },
      { rings: [box(499, 499, 505, 506)], height: 8, estimated: true },
      { rings: [box(500, -5, 505, 5)], height: 25, estimated: true },
      { rings: [box(-510, -5, -505, 5)], height: 15, estimated: true },
    )
    site.features.water.push(tiny)
    const { buildings, water } = cityGrid(site)
    expect(buildings.filter(Boolean)).toHaveLength(2)
    expect(buildings[cellAt(1.5, 1.5)]).toBe(10)
    expect(buildings[cellAt(500, 500)]).toBe(8)
    expect(water.some(Boolean)).toBe(false)
  })
  it('chooses a point on an arm when a narrow concave building misses all centres', () => {
    const site = makeSite()
    const ring: CityPoint[] = [
      [-7, -7],
      [7, -7],
      [7, 7],
      [6, 7],
      [6, -6],
      [-5, -6],
      [-5, 7],
      [-7, 7],
    ]
    site.features.buildings.push({ rings: [ring], height: 12, estimated: false })
    expect(inFootprint([ring], 0, 0)).toBe(false)
    const { buildings } = cityGrid(site)
    expect(buildings.filter(Boolean)).toHaveLength(1)
    expect(buildings[cellAt(-6, 0)]).toBe(12)
  })
})
