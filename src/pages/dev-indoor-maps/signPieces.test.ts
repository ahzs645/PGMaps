import { expect, it } from 'vitest'
import raw from './campus-marks.json'
import { readMarks } from './campusMarks'
import { signThing, stands, type StandingSign } from './signPieces'
import { trianglesOf } from './signs/signArt'
import { designOf, outdoorDesigns } from './signs/signDesigns'
import { hasLetters, written } from './signs/signLetters'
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

it('has a design for every sign on the map', () => {
  const known = new Set(outdoorDesigns.map(({ id }) => id))
  expect(signs.filter(({ shape }) => !known.has(shape)).map(({ id }) => id)).toEqual([])
})

it('builds every sign that is on the map, on the ground', () => {
  expect(signs).toHaveLength(148)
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

it('has another design behind where a sign names one', () => {
  // The middle of what is painted black high up, on the east and west of the post.
  const heads = (own: Partial<StandingSign>) => {
    const east: number[] = []
    const add: Piece = (x, north, up, colour) => {
      if (north < -0.1 && up > 2.58 && up < 2.64 && Math.abs(x) < 0.2 && colour[0] < 60) east.push(x)
    }
    signThing(sign({ shape: 'crossing', bothSides: true, ...own })).draw(() => add, [0], 0)
    return east.length ? east.reduce((a, b) => a + b) / east.length : undefined
  }
  expect(heads({})).toBeLessThan(0)
  expect(heads({ shape: 'crossing-right' })).toBeGreaterThan(0)
})

it('goes on below ground that slopes', () => {
  for (const { id, post, blocks, frame } of outdoorDesigns) {
    const low = Math.min(...drawn(sign({ shape: id }), 0.6).map((p) => p[2]))
    // A plate on a wall or a rail has nothing in the ground.
    const hung = post === undefined && !frame && !blocks?.some((block) => block.low === undefined)
    if (hung) expect(low, id).toBeGreaterThan(0.3)
    else expect(low, id).toBeCloseTo(-0.6)
  }
})

it('needs to know what a sign looks like and which way it faces', () => {
  expect(stands({ ...signs[0], shape: undefined })).toBe(false)
  expect(stands({ ...signs[0], faces: undefined })).toBe(false)
})

it('has every letter of the words on a sign', () => {
  const own = signs.filter(({ says }) => says)
  expect(own.length).toBeGreaterThan(1)
  for (const { id, says, shape } of own) {
    expect(hasLetters(says!), id).toBe(true)
    expect(
      designOf(shape)?.items.some(({ type }) => type === 'said'),
      id,
    ).toBe(true)
  }
  expect(hasLetters('L’Agora & 2: 50 %')).toBe(true)
  expect(hasLetters('ʔəkʷ')).toBe(false)
  // Every letter stands on its line, and is cut without a gap however many hollows it has.
  for (const letter of 'ABDOPQRabdegopq0689&%') {
    const { patches, wide } = written(letter, 0.6)
    const size = (ring: readonly number[][]) =>
      Math.abs(
        ring.reduce(
          (sum, [x, y], i) => sum + x * ring[(i + 1) % ring.length][1] - y * ring[(i + 1) % ring.length][0],
          0,
        ),
      ) / 2
    const want = patches.reduce(
      (sum, { outline, holes = [] }) => sum + size(outline) - holes.reduce((all, hole) => all + size(hole), 0),
      0,
    )
    const cut = trianglesOf(patches)
    let got = 0
    for (let i = 0; i < cut.length; i += 3) got += size(cut.slice(i, i + 3))
    expect(got, letter).toBeCloseTo(want, 5)
    expect(wide, letter).toBeGreaterThan(0.3)
    expect(
      patches.some(({ holes }) => holes),
      letter,
    ).toBe(true)
  }
  expect(Math.max(...written('H', 0.6).patches[0].outline.map(([, up]) => up))).toBeCloseTo(0.6)
})
