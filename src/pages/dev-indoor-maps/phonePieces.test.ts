import { expect, it } from 'vitest'
import raw from './campus-marks.json'
import { noDirections, plainMarks, readMarks, searchMarks, type CampusMark, type PhonePaint } from './campusMarks'
import { groundSince, ownGroundSince } from './campusHistoryGround'
import { marksOfYear, markThings } from './markThings'
import { lights } from './outdoorPieces'
import { BARE_HEIGHT, isPhone, PHONE_HEIGHT, PHONE_SIZE, phoneGlass, phoneThing, POST_BACK } from './phonePieces'
import { pieceVertices, type Piece, type RGB, type Vector } from './solids'

const marks = readMarks(raw)
const phones = marks.filter(isPhone)
const looks = ['simple', 'real'] as const
const paints: (PhonePaint | undefined)[] = [undefined, 'bare', 'olive']
const one: CampusMark = { id: 'a', kind: 'emergency-phone', name: 'A', floor: 'outdoors', at: [-122.8138, 53.8925] }
/** Every point of a phone, in metres from the middle of its foot. */
function drawn(mark: CampusMark, look: (typeof looks)[number], buried = 0) {
  const points: [Vector, RGB][] = []
  const add: Piece = (x, y, up, colour) => points.push([[x, y, up], colour])
  phoneThing(mark, look).draw(() => add, [0], buried)
  return points
}
const metres = ([a, b]: readonly number[], [c, d]: readonly number[]) => Math.hypot((a - c) * 65_600, (b - d) * 111_250)

it('stands on its ground, as high and as wide as it was measured', () => {
  for (const look of looks)
    for (const paint of paints) {
      const points = drawn({ ...one, paint }, look).map(([point]) => point)
      const ups = points.map(([, , up]) => up)
      expect(points.length % 3).toBe(0)
      expect(points.flat().every(Number.isFinite)).toBe(true)
      expect(Math.min(...ups)).toBeCloseTo(0)
      expect(Math.max(...ups)).toBeCloseTo(paint === 'bare' ? BARE_HEIGHT : PHONE_HEIGHT)
      expect(Math.min(...drawn({ ...one, paint }, look, 0.6).map(([[, , up]]) => up))).toBeCloseTo(-0.6)
      const across = points.map(([x]) => x)
      expect(Math.max(...across)).toBeCloseTo(PHONE_SIZE[0] / 2, 1)
      expect(Math.max(...across) + Math.min(...across)).toBeCloseTo(0, 1)
      expect(points.length).toBeLessThan(look === 'real' ? 6000 : 400)
    }
})

it('has its open front the way that it faces, and its post at the back', () => {
  for (const look of looks)
    for (const [faces, east, north] of [
      [0, 0, 1],
      [90, 1, 0],
      [180, 0, -1],
      [270, -1, 0],
    ]) {
      const points = drawn({ ...one, faces }, look).map(([point]) => point)
      const reach = (sign: number) => Math.max(...points.map(([x, y]) => sign * (x * east + y * north)))
      expect(reach(1)).toBeCloseTo(POST_BACK + PHONE_SIZE[1] / 2, 1)
      expect(reach(-1)).toBeLessThan(0.23)
      // Nothing closes the front between the walls: no face lies across it at chest height.
      const front = POST_BACK + PHONE_SIZE[1] / 2
      for (let i = 0; i < points.length; i += 3) {
        const face = points.slice(i, i + 3)
        const across = face.map(([x, y]) => x * north - y * east)
        const ahead = face.map(([x, y]) => x * east + y * north)
        const [low, high] = [Math.min(...face.map((p) => p[2])), Math.max(...face.map((p) => p[2]))]
        if (ahead.every((far) => far > front - 0.1) && low < 1.4 && high > 1.4)
          expect(Math.max(...across) - Math.min(...across)).toBeLessThan(0.1)
      }
    }
})

it('has words, steel and a call box in Real materials only, and the same colours in the dark', () => {
  const colours = (mark: CampusMark, look: (typeof looks)[number]) =>
    new Set(drawn(mark, look).map(([, colour]) => colour.join()))
  expect(colours(one, 'simple').size).toBeLessThan(5)
  expect(colours(one, 'real').size).toBeGreaterThan(9)
  expect(drawn({ ...one, booth: 8 }, 'real').length).toBeGreaterThan(drawn(one, 'real').length)
  const frame = { locate: () => [0, 0, 0] as [number, number, number], metre: 1 }
  for (const look of looks) {
    const own = (dark: boolean) => pieceVertices(frame, dark, (start) => phoneThing(one, look).draw(start, [0], 0))
    const [light, dark] = [own(false), own(true)]
    // The ceiling lamp's glass is that of the street lights, which are drawn darker then.
    if (look === 'simple') expect(dark).toEqual(light)
    else expect(dark.length).toBe(light.length)
  }
})

it('has seven of them on the campus, each beside the ground that it was seen on', () => {
  expect(phones).toHaveLength(7)
  for (const look of looks) expect(markThings(phones, look)).toHaveLength(7)
  for (const { id, at, faces } of phones) {
    expect(faces, id).toBeDefined()
    for (const other of phones) if (other.id !== id) expect(metres(at, other.at), id).toBeGreaterThan(30)
    for (const light of lights) expect(metres(at, light.at), id).toBeGreaterThan(1)
  }
  // The one by the path looks to it, and has its lamp post on the right of whoever stands before it.
  const path = phones.find(({ id }) => id === 'help-phone-neyoh-pathway')!
  expect(path).toMatchObject({ faces: 320, paint: 'olive', booth: 8 })
  expect(Math.min(...lights.map((light) => metres(path.at, light.at)))).toBeCloseTo(2.3, 1)
  expect(phoneGlass(path)).toHaveLength(1)
  expect(metres(phoneGlass(path)[0].at, path.at)).toBeCloseTo(POST_BACK, 2)
})

it('keeps its symbol off the map until it is asked for, and can be walked to', () => {
  expect(plainMarks(marks).some(isPhone)).toBe(false)
  expect(plainMarks(marks, undefined, true).filter(isPhone)).toHaveLength(7)
  expect(searchMarks(marks, 'help line')).toHaveLength(7)
  expect(noDirections('emergency-phone')).toBe(false)
})

it('never stands where its lot or path was not there yet', () => {
  const read = { groundSince, ownGroundSince }
  const since = Object.fromEntries(phones.map(({ id, at }) => [id.slice('help-phone-'.length), ownGroundSince(at)]))
  expect(since).toEqual({
    'residence-court': 2003,
    'residence-parking': 2003,
    'lot-b-middle': 2003,
    'lot-b-south': 2003,
    'lot-a-east': 2003,
    'lot-a-south': 2003,
    'neyoh-pathway': 1997,
  })
  expect(marksOfYear(phones, 1996, read)).toEqual([])
  expect(marksOfYear(phones, 2002, read)).toHaveLength(1)
  expect(marksOfYear(phones, 2003, read)).toHaveLength(7)
  // The others keep to the oldest ground beside them.
  const others = marks.filter(({ kind }) => kind === 'hydrant' || kind === 'flagpole')
  expect(marksOfYear(others, 2002, read)).toEqual(others.filter(({ at }) => groundSince(at) <= 2002))
})
