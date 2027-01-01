import { describe, expect, it } from 'vitest'
import { readSpot, spotAddress, spots } from './address'
import { footing, GIRTH, STEP } from './footing'
import type { Part } from './part'
import { solids } from './solid'
import { EYE, standing, stepped, turned, type Walker } from './walker'

type Corner = [number, number, number]
/** Flat-sided shapes, four corners each. */
const part = (id: string, ground: string | undefined, ...faces: Corner[][]): Part => {
  const positions = Float32Array.from(faces.flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flat()))
  return { id, positions, colours: positions.map(() => 0.5), ...(ground && { ground }) }
}
const level = (x0: number, x1: number, z0: number, z1: number, y: number): Corner[] => [[x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]] // prettier-ignore
const wall = (x: number, z0: number, z1: number, low: number, high: number): Corner[] => [[x, low, z0], [x, high, z0], [x, high, z1], [x, low, z1]] // prettier-ignore

const campus = solids([
  part('lawn', 'grass', level(-20, 20, -20, 20, 0)),
  part('wall', undefined, wall(5, -4, 4, 0, 3)),
  // Three steps up to a deck in the west, with nothing under its far end.
  part('stair', undefined, level(-3, -2, -4, 4, 0.15), level(-4, -3, -4, 4, 0.3), level(-9, -4, -4, 4, 0.45)),
  part('roof', undefined, level(8, 12, -4, 4, 2.6)),
])
const feet = footing(campus)
const walkTo = (from: Corner, dx: number, dz: number) => feet.walk(from, dx, dz)

describe('walking', () => {
  it('goes over the ground and stops at a wall', () => {
    expect(walkTo([0, 0, 10], 3, 0)[0]).toBeCloseTo(3)
    expect(walkTo([0, 0, 0], 10, 0)[0]).toBeCloseTo(5 - GIRTH, 1)
  })
  it('slides along a wall and round its end', () => {
    const [x, , z] = walkTo([4, 0, 0], 3, 3)
    expect(x).toBeLessThan(5)
    expect(z).toBeGreaterThan(2)
  })
  it('climbs a stair and comes down again', () => {
    const up = walkTo([0, 0, 0], -6, 0)
    expect(up[1]).toBeCloseTo(0.45)
    expect(walkTo(up, 6, 0)[1]).toBeCloseTo(0)
  })
  it('passes under a roof and never stands on it', () => expect(walkTo([7, 0, 0], 3, 0)[1]).toBeCloseTo(0))
  it('does not leave the campus', () => expect(walkTo([19, 0, 10], 5, 0)[0]).toBeLessThanOrEqual(20))
  it('takes no step that is too high', () => {
    const kerb = footing(
      solids([part('a', 'walk', level(0, 5, 0, 5, 0)), part('b', undefined, level(3, 5, 0, 5, STEP + 0.1))]),
    )
    expect(kerb.walk([1, 0, 2], 3, 0)[1]).toBeCloseTo(0)
  })
})

describe('someone who walks', () => {
  const still = { ahead: 0, right: 0 }
  it('goes the way they look', () => {
    const north = stepped(standing([0, 0, 10], 0), { ahead: 1, right: 0 }, 1, feet)
    expect(north.foot[2]).toBeCloseTo(10 - 1.9)
    const east = stepped(standing([0, 0, 10], 0), { ahead: 0, right: 1 }, 1, feet)
    expect(east.foot[0]).toBeCloseTo(1.9)
  })
  it('goes no faster at a slant', () => {
    const { foot } = stepped(standing([0, 0, 10], 0), { ahead: 1, right: 1 }, 1, feet)
    expect(Math.hypot(foot[0], foot[2] - 10)).toBeCloseTo(1.9)
  })
  it('is the same one while nothing moves, so the picture can rest', () => {
    const one = standing([0, 0, 10])
    expect(stepped(one, still, 0.1, feet)).toBe(one)
  })
  it('lets the eye follow a step, and settle', () => {
    let one: Walker = { ...standing([-6, 0.45, 0]), eye: EYE }
    one = stepped(one, still, 0.05, feet)
    expect(one.eye).toBeGreaterThan(EYE)
    expect(one.eye).toBeLessThan(EYE + 0.45)
    for (let i = 0; i < 60; i++) one = stepped(one, still, 0.05, feet)
    expect(one.eye).toBeCloseTo(EYE + 0.45)
  })
  it('looks all the way round, and never past straight up', () => {
    expect(turned(standing([0, 0, 0], 350), 20, 200)).toMatchObject({ bearing: 10, pitch: 80 })
  })
})

describe('the address of a spot', () => {
  it('reads what it writes', () => {
    const spot = { lng: -122.8135, lat: 53.89247, bearing: 350 }
    expect(readSpot(spotAddress(spot))).toEqual(spot)
  })
  it('opens at the first place for anything else', () => {
    for (const at of [null, '', 'x', '1,2,3', '-122.8135']) expect(readSpot(at)).toBe(spots[0])
  })
})

describe('parts for the graphics card', () => {
  it('has each corner once, and the ground smooth from one kind to the next', () => {
    const [grass, walk] = solids([
      part('ground-grass', 'grass', [[0, 0, 0], [0, 0, 4], [4, 1, 4], [4, 1, 0]]), // prettier-ignore
      part('ground-walk', 'walk', [[4, 1, 0], [4, 1, 4], [8, 1, 4], [8, 1, 0]]), // prettier-ignore
    ])
    expect(grass.positions).toHaveLength(12)
    expect(grass.indices).toHaveLength(6)
    const shared = (solid: typeof grass) => {
      const at = [0, 1, 2, 3].find((i) => solid.positions[3 * i] === 4 && solid.positions[3 * i + 2] === 0)!
      return [...solid.normals.subarray(3 * at, 3 * at + 3)]
    }
    shared(grass).forEach((v, k) => expect(v).toBeCloseTo(shared(walk)[k]))
    expect(shared(walk)[1]).toBeLessThan(0.999)
  })
})
