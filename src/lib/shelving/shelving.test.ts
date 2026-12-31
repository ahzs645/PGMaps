import { describe, expect, it } from 'vitest'
import { RACK, rackBays, rackFaces, rackLevels, type Rack, type RackFace } from './shelving'

const rack: Rack = {
  line: [
    [0, 0],
    [1.829, 0],
  ],
  toward: [1, 2],
  foot: 5,
}
const range = (faces: RackFace[], k: number) => {
  const all = faces.flatMap(({ corners }) => corners.map((corner) => corner[k]))
  return [Math.min(...all), Math.max(...all)]
}
const near = (values: number[]) => values.map((value) => expect.closeTo(value, 6))

describe('a storage rack', () => {
  it('fills its line, its depth and its height, on the side of the place in front', () => {
    for (const line of [rack.line, [...rack.line].reverse()])
      for (const side of [1, -1])
        for (const plain of [false, true]) {
          const faces = rackFaces({ ...rack, line, toward: [1, 2 * side] }, plain)
          expect(range(faces, 0)).toEqual(near([0, 1.829]))
          expect(range(faces, 1)).toEqual(near(side > 0 ? [0, RACK.depth] : [-RACK.depth, 0]))
          expect(range(faces, 2)).toEqual(near([5, 5 + RACK.height]))
        }
  })
  it('has as many bays as fit, or as many as it is told', () => {
    expect(rackBays(rack)).toBe(1)
    const long = {
      ...rack,
      line: [
        [0, 0],
        [5.5, 0],
      ],
    }
    expect(rackBays(long)).toBe(3)
    expect(rackBays({ ...long, bays: 2 })).toBe(2)
    expect(rackFaces(long, true).length).toBeGreaterThan(2 * rackFaces(rack, true).length)
  })
  it('has its shelves where it is told, or evenly apart', () => {
    const even = rackLevels({ tiers: 4, height: 1.8 })
    expect(even).toHaveLength(4)
    expect(even[2] - even[1]).toBeCloseTo(even[1] - even[0], 6)
    expect(even[3]).toBeLessThan(1.8)
    const tops = (faces: RackFace[]) => [
      ...new Set(faces.filter(({ part, normal }) => part === 'deck' && normal[2] === 1).map((f) => f.corners[0][2])),
    ]
    const own = tops(rackFaces({ ...rack, deck: 'board', levels: [0.2, 1.1] }))
    expect(own).toEqual(near([5.2, 6.1]))
  })
  it('can be seen through where its shelves are wire, and not where they are boards', () => {
    const area = (faces: RackFace[]) =>
      faces
        .filter(({ part, normal }) => part === 'deck' && normal[2] === 1)
        .reduce(
          (sum, { corners: [a, b, , d] }) =>
            sum + Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(d[0] - a[0], d[1] - a[1]),
          0,
        )
    const whole = area(rackFaces({ ...rack, deck: 'board' }))
    expect(whole).toBeGreaterThan(4)
    expect(area(rackFaces(rack))).toBeLessThan(0.3 * whole)
  })
  it('is flat everywhere', () => {
    for (const { corners, normal } of rackFaces(rack)) {
      expect(Math.hypot(...normal)).toBeCloseTo(1, 6)
      for (const corner of corners.slice(1))
        expect(corner.reduce((sum, value, k) => sum + (value - corners[0][k]) * normal[k], 0)).toBeCloseTo(0, 6)
    }
  })
  it('can stand in a room on its middle', () => {
    expect(range(rackFaces({ ...rack, on: 'middle' }), 1)).toEqual(near([-RACK.depth / 2, RACK.depth / 2]))
  })
})
