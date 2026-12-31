import { describe, expect, it } from 'vitest'
import { BURIED } from './courtyard'
import { gardens, gardenThings, stoneThing, terraceThing, wallThing } from './gardenThings'
import type { Piece, RGB, XY } from './solids'
import type { StandingThing } from './standing'

const metres = ([lng, lat]: XY, [toLng, toLat]: XY) => Math.hypot((toLng - lng) * 65600, (toLat - lat) * 111250)
const drawn = (thing: StandingThing, buried = 0) => {
  const points: { at: XY; reach: number; up: number; colour: RGB }[] = []
  const start = (at: XY): Piece => {
    return (x, y, up, colour) => void points.push({ at, reach: Math.hypot(x, y), up, colour })
  }
  thing.draw(
    start,
    thing.places.map(() => 0),
    buried,
  )
  return points
}
const ups = (thing: StandingThing, buried = 0) => drawn(thing, buried).map(({ up }) => up)

describe('What the gardens hold', () => {
  it('joins the runs of each wall end to end, low and with a level top', () => {
    for (const { id, runs } of gardens.walls) {
      runs.forEach(([lng, lat, toLng, toLat, high], i) => {
        if (i) expect([lng, lat], id).toEqual(runs[i - 1].slice(2, 4))
        const run = metres([lng, lat], [toLng, toLat])
        expect(run, id).toBeGreaterThan(0.5)
        expect(run, id).toBeLessThan(7)
        expect(high, id).toBeGreaterThan(0.09)
        expect(high, id).toBeLessThan(1)
      })
      for (const look of ['simple', 'real'] as const) {
        const up = ups(wallThing(runs, look))
        expect(Math.max(...up)).toBeCloseTo(Math.max(...runs.map((run) => run[4])))
        expect(Math.min(...up)).toBeCloseTo(0)
      }
    }
  })

  it('has courses of blocks only in the real look', () => {
    const { runs } = gardens.walls[0]
    const colours = (look: 'simple' | 'real') =>
      new Set(drawn(wallThing(runs, look)).map(({ colour }) => String(colour)))
    expect(colours('simple').size).toBe(2)
    expect(colours('real').size).toBe(3)
    expect(gardenThings('real').length - gardenThings('simple').length).toBe(gardens.stones.length)
  })

  it('keeps every boulder as big as it was measured', () => {
    for (const stone of gardens.stones) {
      const points = drawn(stoneThing(stone, 'real'))
      // Never quite as far out on all sides as a ring would be.
      const reach = Math.max(...points.map((point) => point.reach))
      expect(reach / stone[2]).toBeGreaterThan(0.45)
      expect(reach / stone[2]).toBeLessThan(0.65)
      expect(Math.max(...points.map(({ up }) => up))).toBeCloseTo(stone[3])
      expect(stone[2]).toBeLessThan(3)
      expect(stone[3]).toBeLessThan(1.6)
    }
  })

  it('puts the terrace on the path beside it, with two steps under its floor', () => {
    const tops = new Set(ups(terraceThing(gardens.terraces[0], 'simple')).map((up) => up.toFixed(2)))
    for (const up of ['0.05', '-0.10', '-0.25']) expect(tops).toContain(up)
    const [beside] = terraceThing(gardens.terraces[0], 'simple').places
    expect(metres(beside, gardens.terraces[0].at)).toBeCloseTo(5.8, 0)
  })

  it('goes into the ground, and stays under the roof heights that were measured', () => {
    for (const look of ['simple', 'real'] as const)
      for (const thing of gardenThings(look)) {
        const up = ups(thing, BURIED)
        expect(up.every(Number.isFinite)).toBe(true)
        expect(Math.min(...up)).toBeLessThan(-0.1)
        expect(Math.max(...up)).toBeLessThan(4)
      }
  })

  it('gives every raised bed a corner to measure from and none that turns inwards from its middle', () => {
    for (const { id, outline, high } of gardens.raisedBeds) {
      const middle = [0, 1].map((axis) => outline.reduce((sum, at) => sum + at[axis], 0) / outline.length)
      const turns = outline.map(([x, y], i) => {
        const [u, v] = outline[(i + 1) % outline.length]
        return Math.sign((x - middle[0]) * (v - middle[1]) - (y - middle[1]) * (u - middle[0]))
      })
      expect(new Set(turns), id).toEqual(new Set([-1]))
      expect(high, id).toBeLessThan(1)
    }
  })

  it('leaves out in a past year what was not there yet', () => {
    expect(gardenThings('real', 2008)).toHaveLength(0)
    expect(gardenThings('real', 2010)).toHaveLength(1)
    expect(gardenThings('simple', 2015)).toHaveLength(1 + gardens.walls.length)
  })
})
