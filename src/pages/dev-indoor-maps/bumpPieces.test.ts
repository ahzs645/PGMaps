import { expect, it } from 'vitest'
import raw from './campus-marks.json'
import { BUMP_HEIGHT, BUMP_LENGTH, bumpThing, isBump } from './bumpPieces'
import { markProblems, noDirections, plainMarks, readMarks, searchMarks, type CampusMark } from './campusMarks'
import { editMark } from './marksDraft'
import { planSymbols } from './planSymbols'
import type { Piece, RGB, Vector, XY } from './solids'

const marks = readMarks(raw)
const bumps = marks.filter(isBump)
const HERE: XY = [-122.8138, 53.8925]
const one: CampusMark = { id: 'a', kind: 'speed-bump', name: 'A', floor: 'outdoors', at: HERE, faces: 0, width: 9 }
const metres = ([lng, lat]: readonly number[]) => [
  (lng - HERE[0]) * 111_300 * Math.cos((HERE[1] * Math.PI) / 180),
  (lat - HERE[1]) * 111_300,
]
/** Every point of a bump in metres from `HERE`, on ground whose height `ground` says. */
function drawn(mark: CampusMark, ground = (_x: number, _y: number) => 0, buried = 0) {
  const points: [Vector, RGB][] = []
  const { places, draw } = bumpThing(mark, 'real', false)
  const start = (place: XY, height: number): Piece => {
    const [east, north] = metres(place)
    return (x, y, up, colour) => points.push([[east + x, north + y, height + up], colour])
  }
  draw(
    start,
    places.map((place) => ground(metres(place)[0], metres(place)[1])),
    buried,
  )
  return points
}
const span = (points: [Vector, RGB][], axis: 0 | 1 | 2) => {
  const all = points.map(([point]) => point[axis])
  return Math.max(...all) - Math.min(...all)
}

it('goes from side to side of the road, 1.5 m along it, and is low', () => {
  const points = drawn(one)
  expect(points.length % 3).toBe(0)
  expect(span(points, 0)).toBeCloseTo(9, 2)
  expect(span(points, 1)).toBeCloseTo(BUMP_LENGTH, 2)
  expect(Math.max(...points.map(([[, , up]]) => up))).toBeGreaterThan(BUMP_HEIGHT)
  expect(Math.max(...points.map(([[, , up]]) => up))).toBeLessThan(0.07)
  const turned = drawn({ ...one, faces: 90 })
  expect([span(turned, 0), span(turned, 1)].map((n) => Math.round(n * 100) / 100)).toEqual([BUMP_LENGTH, 9])
})

it('has three bars in its other colour, which are as long as it is wide', () => {
  const [asphalt] = drawn(one).map(([, colour]) => colour)
  const bars = drawn(one).filter(([, colour]) => colour !== asphalt)
  expect(span(bars, 0)).toBeCloseTo(9, 2)
  expect(new Set(bars.map(([[, y]]) => y.toFixed(2))).size).toBe(6)
})

it('lies on a road that goes up and leans', () => {
  const slope = (x: number, y: number) => 0.08 * y + 0.03 * x
  for (const [[x, y, up]] of drawn({ ...one, faces: 30 }, slope)) {
    expect(up - slope(x, y)).toBeGreaterThan(-0.001)
    expect(up - slope(x, y)).toBeLessThan(0.07)
  }
  expect(Math.min(...drawn(one, undefined, 0.6).map(([[, , up]]) => up))).toBeLessThan(-0.1)
})

it('is found by its name, shows no symbol until then, and nobody is sent to one', () => {
  expect(bumps.length).toBeGreaterThan(0)
  for (const query of ['speed bump', 'speed bumps', 'bump'])
    expect(searchMarks(marks, query).filter(isBump), query).toHaveLength(bumps.length)
  expect(searchMarks(marks, 'parking lot a').some(isBump)).toBe(false)
  expect(noDirections('speed-bump')).toBe(true)
  expect(plainMarks(marks).some(isBump)).toBe(false)
  expect(plainMarks(marks, undefined, true).some(isBump)).toBe(false)
  expect(plainMarks(marks, bumps[0].id).some(isBump)).toBe(true)
  expect(planSymbols(bumps, new Set(['feature']))).toEqual([])
})

it('keeps the width on a speed bump outdoors only', () => {
  expect(markProblems(one)).toEqual([])
  for (const change of [{ width: 0.5 }, { width: '9' }, { kind: 'sign' }, { faces: 360 }])
    expect(markProblems({ ...one, ...change }), JSON.stringify(change)).not.toEqual([])
  expect(editMark([one], 'a', { kind: 'hydrant' })[0].width).toBeUndefined()
})
