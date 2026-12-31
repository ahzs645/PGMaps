import { describe, expect, it } from 'vitest'
import { offsetCoordinate } from './engine'
import { footprintReach, type FootprintArea, type FootprintStation } from './footprintEncroachment'
import type { Coordinate } from './types'

const origin: Coordinate = [-122.75, 53.9]
/** A straight road due north, a station every 20 m, each side `side` m wide. */
const road = (side: number | null, length = 200, spacing = 20): FootprintStation[] =>
  Array.from({ length: length / spacing + 1 }, (_, i) => ({
    chainage: i * spacing,
    coordinate: offsetCoordinate(origin, 0, i * spacing),
    bearing: 0,
    leftWidth: 2.5,
    rightWidth: 2.5,
    leftDaylightM: side,
    rightDaylightM: side,
    complete: side !== null,
  }))
/** A rectangle `east0`–`east1` m east of the road, `north0`–`north1` m along it. */
const box = (id: string, east0: number, east1: number, north0: number, north1: number): FootprintArea => {
  const at = (e: number, n: number) => offsetCoordinate(offsetCoordinate(origin, 0, n), 90, e)
  return {
    id,
    name: id,
    rings: [[at(east0, north0), at(east1, north0), at(east1, north1), at(east0, north1), at(east0, north0)]],
  }
}

describe('the footprint, not only the centreline', () => {
  it('finds an area the batter reaches that the centreline never enters', () => {
    const area = box('patch', 6, 30, 50, 90)
    expect(footprintReach(road(4), [area], 30).hits).toEqual([])
    const { hits } = footprintReach(road(8), [area], 30)
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ areaId: 'patch', start: 40, end: 100 })
  })

  it('finds an area narrower than the station spacing that the strip passes over', () => {
    // 2 m wide, across the road between the stations at 60 and 80 m.
    const sliver = box('sliver', -20, 20, 69, 71)
    expect(footprintReach(road(6), [sliver], 30).hits).toEqual([
      { areaId: 'sliver', name: 'sliver', start: 60, end: 80 },
    ])
  })

  it('takes the clearing edge when it is wider than the catch point', () => {
    const stations = road(4).map((s) => ({ ...s, leftClearingM: 12, rightClearingM: 12 }))
    expect(footprintReach(stations, [box('patch', 10, 30, 50, 90)], 30).hits).toHaveLength(1)
  })

  it('respects a hole the whole strip stays inside', () => {
    const outer = box('reserve', -60, 60, -40, 240).rings[0]
    const hole = box('hole', -20, 20, -20, 220).rings[0]
    expect(footprintReach(road(6), [{ id: 'reserve', name: 'reserve', rings: [outer, hole] }], 30).hits).toEqual([])
  })

  it('reports an untested stretch only where an area lies within the section reach', () => {
    const near = box('near', 20, 40, 50, 90)
    const far = box('far', 200, 220, 50, 90)
    const { hits, untested } = footprintReach(road(null), [near, far], 30)
    expect(hits).toEqual([])
    expect(untested.map((item) => item.areaId)).toEqual(['near'])
  })
})
