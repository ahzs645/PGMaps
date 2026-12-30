import { describe, expect, it, vi } from 'vitest'
import { cellAt } from './grid'
import { createStreamlines, drawStreamlines, type Streamlines } from './streamlines'
import { CITY_CELL, CITY_N, type CityGrid } from './types'
import { cityWind } from './wind'

const size = CITY_N ** 2
function grid(): CityGrid {
  return { buildings: new Float32Array(size), water: new Uint8Array(size), elevation: new Float32Array(size) }
}
const eastward = { east: new Float32Array(size).fill(0.5), north: new Float32Array(size) }

function frame(paths: Streamlines, time: number) {
  const values: number[] = []
  drawStreamlines(paths, 36, time, (...segment) => values.push(...segment))
  return Float64Array.from(values)
}

describe('City wind trails', () => {
  it('seeds a static frame deterministically and scrubs in either direction through a seamless minute', () => {
    const city = grid()
    const paths = createStreamlines(city, eastward)
    const first = frame(paths, 0)
    const middle = frame(paths, 37.5)
    expect(first.length).toBeGreaterThan(500 * 6)
    expect(middle[0]).not.toBe(first[0])
    for (const actual of [frame(paths, 0), frame(paths, 60), frame(createStreamlines(city, eastward), 0)]) {
      expect(actual.length).toBe(first.length)
      expect(actual.every((value, i) => first[i] === value)).toBe(true)
    }
  })

  it('advects heads according to the local speed factor in physical metres per second', () => {
    const paths = createStreamlines(grid(), eastward)
    function heads(speed: number, time: number) {
      // In an eastward flow the final segment on each latitude ends at its particle head.
      const results = new Map<number, number>()
      drawStreamlines(paths, speed, time, (x, y, east, north, factor, alpha) => {
        if (east <= x || north !== y || Math.abs(factor - 0.5) > 1e-8) throw Error('Wrong velocity')
        if (alpha > 0.5) results.set(north, east)
      })
      return results
    }
    for (const speed of [18, 36]) {
      const first = heads(speed, 0)
      const next = heads(speed, 0.2)
      let matched = 0
      for (const [north, east] of first) {
        const moved = next.get(north)
        if (moved === undefined) continue
        const displacement = moved - east
        if (Math.abs(displacement - (speed / 3.6) * 0.5 * 0.2) < 1e-7) matched++
      }
      // A few particles fade out at the boundary before the second frame.
      expect(matched).toBeGreaterThan(800)
    }
  })

  it('stays within the draw budget and outside buildings on a narrow street grid', () => {
    const city = grid()
    for (let i = 0; i < size; i++) {
      if ((i % CITY_N) % 9 > 0 && Math.floor(i / CITY_N) % 9 > 0) city.buildings[i] = 20
    }
    const paths = createStreamlines(city, cityWind(city, 225))
    for (const time of [0, 16.25, 59.9]) {
      let count = 0
      let particles = 0
      let lastX = Infinity
      let lastY = Infinity
      drawStreamlines(paths, 110, time, (x, y, east, north, factor, opacity) => {
        count++
        if (Math.hypot(x - lastX, y - lastY) > 1e-6) particles++
        lastX = east
        lastY = north
        const dx = east - x
        const dy = north - y
        if (!(Math.hypot(dx, dy) <= CITY_CELL / 2 && opacity > 0 && opacity <= 1 && factor > 0))
          throw Error('Invalid wind segment')
        for (let k = 0; k <= 8; k++) {
          if (city.buildings[cellAt(x + (dx * k) / 8, y + (dy * k) / 8)] !== 0) throw Error('Left open air')
        }
      })
      expect(particles).toBe(paths.length)
      expect(particles).toBeGreaterThan(500)
      expect(count).toBeLessThan(12_000)
    }
  })

  it('prevents diagonal shortcuts across a one-cell wall even if the supplied wind ignores it', () => {
    const city = grid()
    const diagonal = (i: number) => Math.floor(i / CITY_N) + (i % CITY_N)
    for (let i = 0; i < size; i++) if (diagonal(i) % 5 === 0) city.buildings[i] = 10
    const paths = createStreamlines(city, { ...eastward, north: new Float32Array(size).fill(-0.5) })
    expect(paths.length).toBeGreaterThan(500)
    for (const path of paths) {
      const { points, first, last } = path
      const stripe = (i: number) => Math.floor(diagonal(cellAt(points[3 * i], points[3 * i + 1])) / 5)
      if (stripe(first) !== stripe(last)) throw Error('Crossed a diagonal wall')
    }
  })

  it('does not invent flow in calm conditions, enclosed cells or solid blocks', () => {
    const city = grid()
    const draw = vi.fn()
    const paths = createStreamlines(city, eastward)
    for (const speed of [0, -1, NaN, Infinity]) drawStreamlines(paths, speed, 2, draw)
    expect(draw).not.toHaveBeenCalled()
    city.buildings.fill(25)
    expect(createStreamlines(city, eastward)).toHaveLength(0)
    city.buildings[cellAt(0, 0)] = 0
    expect(createStreamlines(city, cityWind(city, 90))).toHaveLength(0)
  })
})
