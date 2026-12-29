import { describe, expect, it } from 'vitest'
import { squareShapes } from './squares'
import type { TreeCity } from './types'

describe('squareShapes', () => {
  it('puts each hectare where it is, with what changed', () => {
    const squares: TreeCity['squares'] = {
      zone: 10,
      west: 516000,
      north: 5974000,
      size: 100,
      community: [3],
      column: [2],
      row: [1],
      was: [40],
      is: [25],
      lost: [20],
      gained: [5],
    }
    const [{ properties, geometry }] = squareShapes({ squares }).features
    expect(properties).toEqual({ id: 0, cover: 25, change: -15, community: 3 })
    const [[west, north], [, south], [east]] = geometry.coordinates[0]
    expect([west, north]).toEqual([expect.closeTo(-122.7534, 4), expect.closeTo(53.9134, 3)])
    expect((north - south) * 111_320).toBeCloseTo(100, 0)
    expect(Math.abs((east - west) * 111_320 * Math.cos((north * Math.PI) / 180) - 100)).toBeLessThan(1)
  })
})
