import { describe, expect, it } from 'vitest'
import { chooseSites, coverage, served, type Doors } from './sites'

const walk = { near: 50, far: 250 }
/** Doors and possible sites along one street, by metre. */
const street = (doors: [at: number, weight: number][], sites: number[]): Doors => ({
  weight: doors.map(([, weight]) => weight),
  metres: sites.map((site) => Float64Array.from(doors, ([at]) => Math.abs(at - site))),
})

describe('bike parking sites', () => {
  it('serves less the further the walk', () => {
    expect([0, 50, 150, 250, 900].map((metres) => served(metres, 50, 250))).toEqual([1, 1, 0.5, 0, 0])
  })
  it('puts the first where most trade is, and the next where it is not served', () => {
    const doors = street(
      [
        [0, 5],
        [1000, 3],
      ],
      [0, 500, 1000],
    )
    expect(chooseSites(doors, [], 1, walk)).toEqual([0])
    expect(chooseSites(doors, [0], 1, walk)).toEqual([2])
    expect(coverage(doors, [0], walk)).toBeCloseTo(5 / 8)
  })
  it('moves the first choice when two are better apart', () => {
    // One site does best in the middle; two do best at the ends.
    const doors = street(
      [
        [0, 1],
        [150, 0.1],
        [300, 1],
      ],
      [0, 150, 300],
    )
    expect(chooseSites(doors, [], 1, walk)).toEqual([1])
    expect(chooseSites(doors, [], 2, walk).sort()).toEqual([0, 2])
  })
})
