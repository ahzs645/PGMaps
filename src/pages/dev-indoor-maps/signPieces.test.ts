import { expect, it } from 'vitest'
import raw from './campus-marks.json'
import { readMarks, signShapes, type SignShape } from './campusMarks'
import { hasLetters, written } from './signLetters'
import { signThing, stands, type StandingSign } from './signPieces'
import type { Piece, Vector } from './solids'

const signs = readMarks(raw).filter(stands)
const sign = (own: Partial<StandingSign>): StandingSign => ({ ...signs[0], shape: 'upright', faces: 0, ...own })
/** Every point of a sign, in metres from the middle of its foot. */
function drawn(mark: StandingSign, buried = 0) {
  const points: Vector[] = []
  const add: Piece = (x, y, up) => points.push([x, y, up])
  signThing(mark).draw(() => add, [0], buried)
  return points
}
const reach = (points: Vector[], axis: 0 | 1 | 2) => {
  const values = points.map((p) => p[axis])
  return Math.max(...values) - Math.min(...values)
}

it('builds every sign that is on the map, on the ground', () => {
  expect(signs).toHaveLength(147)
  for (const mark of signs) {
    const points = drawn(mark)
    expect(points.length % 3, mark.id).toBe(0)
    expect(Math.min(...points.map((p) => p[2])), mark.id).toBeGreaterThanOrEqual(0)
    expect(Math.max(...points.map((p) => p[2])), mark.id).toBeLessThan(3.7)
    expect(points.flat().every(Number.isFinite), mark.id).toBe(true)
  }
})

it('turns a sign the way its mark faces', () => {
  const north = drawn(sign({ shape: 'entrance', faces: 0 }))
  expect(reach(north, 0)).toBeCloseTo(5.3, 1)
  expect(reach(north, 1)).toBeLessThan(0.7)
  expect(reach(drawn(sign({ shape: 'entrance', faces: 90 })), 1)).toBeCloseTo(5.3, 1)
  // The plate itself is in front of its post.
  expect(drawn(sign({ shape: 'on-post', faces: 90 })).every(([east]) => east > 0.08)).toBe(true)
  expect(drawn(sign({ shape: 'on-post', faces: 180 })).every(([, y]) => y < -0.08)).toBe(true)
})

it('leaves the back of a road sign bare', () => {
  const colours = (own: Partial<StandingSign>, front: boolean) => {
    const seen = new Set<string>()
    const add: Piece = (_, north, up, colour) => {
      // Past the metal the sign is made of.
      if (up > 2.1 && (front ? north > 0.12 : north < -0.12)) seen.add(colour.join())
    }
    signThing(sign({ shape: 'stop', ...own })).draw(() => add, [0], 0)
    return seen.size
  }
  expect(colours({}, true)).toBe(2)
  expect(colours({}, false)).toBe(0)
  expect(colours({ bothSides: true }, false)).toBe(2)
})

it('paints the back only where it can be read', () => {
  const backs = (own: Partial<StandingSign>) => drawn(sign(own)).filter(([, north]) => north < -0.09 && north > -0.12)
  expect(backs({}).length).toBe(0)
  expect(backs({ bothSides: true }).length).toBeGreaterThan(0)
})

it('goes on below ground that slopes', () => {
  const hung: SignShape[] = [
    'plate',
    'on-post',
    'wall-map',
    'wall-board',
    'wall-plaque',
    'rail-board',
    'office-hung',
    'office-wall',
  ]
  for (const shape of Object.keys(signShapes) as SignShape[]) {
    const low = Math.min(...drawn(sign({ shape }), 0.6).map((p) => p[2]))
    if (hung.includes(shape)) expect(low, shape).toBeGreaterThan(0.3)
    else expect(low, shape).toBeCloseTo(-0.6)
  }
})

it('needs to know what a sign looks like and which way it faces', () => {
  expect(stands({ ...signs[0], shape: undefined })).toBe(false)
  expect(stands({ ...signs[0], faces: undefined })).toBe(false)
})

it('has every letter of the words on a sign', () => {
  const said = signs.flatMap(({ says }) => says ?? [])
  expect(said.length).toBeGreaterThan(1)
  expect(said.filter((words) => !hasLetters(words))).toEqual([])
  expect(hasLetters('AGORA & 2')).toBe(false)
  expect(written('IL', 0.6).wide).toBeCloseTo((1.7 + 4) * 0.1)
  // Every stroke is a strip of some length.
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/-.')
    for (const strip of written(letter, 0.6).strips) expect(strip.flat().every(Number.isFinite), letter).toBe(true)
})
