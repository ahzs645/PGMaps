import { describe, expect, it } from 'vitest'
import { wholeCatchments } from './wholeCatchments'
import type { Coordinate } from './types'

// Coordinates are metres here: the projection is the identity.
const toGrid = (c: Coordinate) => [c[0], c[1]] as [number, number]
const toLonLat = (xy: [number, number]) => [xy[0], xy[1]] as Coordinate

/** A valley down the y axis, falling south, between side ridges at x = ±200 m and a head ridge at y = 300 m. */
const basin = {
  elevationAt(x: number, y: number) {
    const along = y < 300 ? 0.1 * y : 0.1 * (600 - y)
    const across = Math.abs(x) < 200 ? 0.2 * Math.abs(x) : 0.2 * (400 - Math.abs(x))
    return 100 + along + across
  },
}

describe('wholeCatchments', () => {
  it('measures a closed basin whole, to its ridges', () => {
    const run = wholeCatchments({
      source: basin,
      points: [{ id: 'mapped:a', coordinate: [0, 0] }],
      toGrid,
      toLonLat,
      cellM: 10,
      marginM: 600,
    })
    const [catchment] = run.catchments
    expect(catchment.atLeast).toBe(false)
    // At most the 12 ha between the ridges; D8 carries the sides diagonally, so the lowest corners join below it.
    expect(catchment.areaHa).toBeGreaterThan(8)
    expect(catchment.areaHa).toBeLessThan(13.5)
  })

  it('calls a catchment cut by the box "at least"', () => {
    const run = wholeCatchments({
      source: basin,
      points: [{ id: 'mapped:a', coordinate: [0, 0] }],
      toGrid,
      toLonLat,
      cellM: 10,
      marginM: 150,
    })
    expect(run.catchments[0].atLeast).toBe(true)
    expect(run.catchments[0].areaHa).toBeLessThan(12)
  })

  it('snaps a crossing to the largest flow nearby', () => {
    const run = wholeCatchments({
      source: basin,
      points: [{ id: 'modelled:b', coordinate: [30, 0] }],
      toGrid,
      toLonLat,
      cellM: 10,
      marginM: 600,
      snapM: 45,
    })
    expect(run.catchments[0].snappedM).toBeGreaterThanOrEqual(30)
    expect(run.catchments[0].snappedM).toBeLessThanOrEqual(45)
    expect(run.catchments[0].areaHa).toBeGreaterThan(8)
  })

  it('coarsens the cell to fit the budget', () => {
    const run = wholeCatchments({
      source: basin,
      points: [{ id: 'x', coordinate: [0, 0] }],
      toGrid,
      toLonLat,
      cellM: 10,
      marginM: 600,
      maxCells: 2_000,
    })
    expect(run.cellM).toBeGreaterThan(10)
  })

  it('reports missing ground as "at least"', () => {
    const holed = { elevationAt: (x: number, y: number) => (y > 200 ? NaN : basin.elevationAt(x, y)) }
    const run = wholeCatchments({
      source: holed,
      points: [{ id: 'x', coordinate: [0, 0] }],
      toGrid,
      toLonLat,
      cellM: 10,
      marginM: 600,
    })
    expect(run.catchments[0].atLeast).toBe(true)
  })
})
