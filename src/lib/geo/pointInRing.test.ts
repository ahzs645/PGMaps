import { describe, expect, it } from 'vitest'
import { pointInPolygons, pointInRing, pointInRings } from './pointInRing'

const square = (from: number, to: number): [number, number][] => [
  [from, from],
  [to, from],
  [to, to],
  [from, to],
]

describe('pointInRing', () => {
  it('answers the same for a closed and an open ring, either way round', () => {
    const open = square(0, 10)
    for (const ring of [open, [...open, open[0]], [...open].reverse()]) {
      expect(pointInRing(5, 5, ring)).toBe(true)
      expect(pointInRing(11, 5, ring)).toBe(false)
      expect(pointInRing(5, -1, ring)).toBe(false)
    }
  })

  it('follows a bay in the outline, and a level edge', () => {
    const bay = [
      [0, 0],
      [10, 0],
      [10, 10],
      [5, 2],
      [0, 10],
    ]
    expect(pointInRing(5, 1, bay)).toBe(true)
    expect(pointInRing(5, 5, bay)).toBe(false)
    expect(pointInRing(1, 5, bay)).toBe(true)
  })

  it('has nothing inside an empty ring', () => {
    expect(pointInRing(0, 0, [])).toBe(false)
    expect(pointInRings(0, 0, [])).toBe(false)
  })

  it('takes a hole back out, and counts an island in the hole', () => {
    const rings = [square(0, 10), square(2, 8), square(4, 6)]
    expect(pointInRings(1, 1, rings)).toBe(true)
    expect(pointInRings(3, 3, rings)).toBe(false)
    expect(pointInRings(5, 5, rings)).toBe(true)
  })

  it('finds a point in any polygon of several', () => {
    const polygons = [[square(0, 10), square(2, 8)], [square(20, 30)]]
    expect(pointInPolygons(1, 1, polygons)).toBe(true)
    expect(pointInPolygons(5, 5, polygons)).toBe(false)
    expect(pointInPolygons(25, 25, polygons)).toBe(true)
  })
})
