import { expect, it } from 'vitest'
import raw from './campus-marks.json'
import { hydrantPaints, noDirections, plainMarks, readMarks, searchMarks, type CampusMark } from './campusMarks'
import { groundSince } from './campusHistoryGround'
import { HYDRANT_HEIGHT, STICK_HEIGHT, hydrantThing, isHydrant } from './hydrantPieces'
import { lights } from './outdoorPieces'
import { pieceVertices, type Piece, type RGB, type Vector } from './solids'

const marks = readMarks(raw)
const hydrants = marks.filter(isHydrant)
const one: CampusMark = { id: 'a', kind: 'hydrant', name: 'A', floor: 'outdoors', at: [-122.8138, 53.8925] }
/** Every point of a hydrant, in metres from the middle of its foot. */
function drawn(mark: CampusMark, buried = 0) {
  const points: [Vector, RGB][] = []
  const add: Piece = (x, y, up, colour) => points.push([[x, y, up], colour])
  hydrantThing(mark).draw(() => add, [0], buried)
  return points
}

it('stands a hydrant on its ground, as high as it was measured', () => {
  for (const height of [undefined, 0.6, 1]) {
    const ups = drawn({ ...one, height }).map(([[, , up]]) => up)
    expect(ups.length % 3).toBe(0)
    expect(ups.every(Number.isFinite)).toBe(true)
    expect(Math.min(...ups)).toBe(0)
    // The stick is over it.
    expect(Math.max(...ups)).toBeCloseTo(STICK_HEIGHT)
    expect(ups.some((up) => Math.abs(up - (height ?? HYDRANT_HEIGHT)) < 1e-6)).toBe(true)
    // On below ground that slopes.
    expect(Math.min(...drawn({ ...one, height }, 0.6).map(([[, , up]]) => up))).toBeCloseTo(-0.6)
  }
  expect(drawn(one).length).toBeLessThan(2400)
})

it('turns its large outlet the way that it faces, with a cap on each side', () => {
  const reach = (mark: CampusMark, east: number, north: number) =>
    Math.max(...drawn(mark).map(([[x, y]]) => x * east + y * north))
  for (const [faces, east, north] of [
    [0, 0, 1],
    [90, 1, 0],
    [180, 0, -1],
  ]) {
    expect(reach({ ...one, faces }, east, north)).toBeCloseTo(0.21, 2)
    expect(reach({ ...one, faces }, -east, -north)).toBeLessThan(0.16)
    for (const side of [1, -1]) expect(reach({ ...one, faces }, north * side, -east * side)).toBeCloseTo(0.2, 2)
  }
})

it('has the same colours in the dark', () => {
  const frame = { locate: () => [0, 0, 0] as [number, number, number], metre: 1 }
  const colours = (dark: boolean) => pieceVertices(frame, dark, (start) => hydrantThing(one).draw(start, [0], 0))
  expect(colours(true)).toEqual(colours(false))
  const looks = Object.keys(hydrantPaints).map((paint) =>
    [...new Set(drawn({ ...one, paint: paint as CampusMark['paint'] }).map(([, colour]) => colour.join()))].join(' '),
  )
  expect(new Set(looks).size).toBe(looks.length)
})

it('is found by its name, shows no symbol until then, and no directions end at one', () => {
  expect(hydrants.length).toBeGreaterThan(0)
  const ids = hydrants.map(({ id }) => id)
  for (const query of ['hydrant', 'fire hydrant', 'Hydrants'])
    expect(
      searchMarks(marks, query).map(({ id }) => id),
      query,
    ).toEqual(ids)
  for (const query of ['fire', 'Parking Lot A', 'bus loop'])
    expect(searchMarks(marks, query).some(isHydrant), query).toBe(false)
  expect(plainMarks(marks, undefined, true).some(isHydrant)).toBe(false)
  expect(
    plainMarks(marks, ids[0])
      .filter(isHydrant)
      .map(({ id }) => id),
  ).toEqual([ids[0]])
  expect(noDirections('hydrant')).toBe(true)
})

it('stands apart from the others and from the lights, on ground with a date', () => {
  const metres = ([a, b]: readonly number[], [c, d]: readonly number[]) =>
    Math.hypot((a - c) * 65_600, (b - d) * 111_250)
  for (const { id, at } of hydrants) {
    for (const other of hydrants) if (other.id !== id) expect(metres(at, other.at), id).toBeGreaterThan(5)
    for (const light of lights) expect(metres(at, light.at), id).toBeGreaterThan(0.4)
    expect(groundSince(at), id).toBeLessThanOrEqual(2024)
  }
})
