import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import raw from './campus-curbs.json'
import {
  BLOCK_WIDTH,
  CURB_STEP,
  CURB_WIDTH,
  curbKinds,
  curbPaints,
  curbPoints,
  curbThings,
  type CampusCurbs,
  type Curb,
} from './curbPieces'
import type { Piece, Vector, XY } from './solids'

const { curbs } = raw as unknown as CampusCurbs
const LAT = 111_300
const LNG = LAT * Math.cos((53.8925 * Math.PI) / 180)
const HERE: XY = [-122.8138, 53.8925]
const at = (east: number, north: number): XY => [HERE[0] + east / LNG, HERE[1] + north / LAT]
const metres = ([x, y]: XY, from = HERE): XY => [(x - from[0]) * LNG, (y - from[1]) * LAT]
const made = (line: XY[], more?: Partial<Curb>): Curb => ({
  id: 'made-up',
  kind: 'raised',
  height: 0.15,
  high: 'left',
  line,
  ...more,
})
/** Every corner of a curb in metres from `HERE`, on ground whose height `ground` says. */
function drawn(curb: Curb, buried = 0.6, ground: (at: XY) => number = () => 0, others: Curb[] = []) {
  const corners: Vector[] = []
  for (const { places, draw } of curbThings(curb, 'real', false, others))
    draw(
      (place, height): Piece => {
        const [east, north] = metres(place)
        return (x, y, up) => corners.push([east + x, north + y, height + up])
      },
      places.map(ground),
      buried,
    )
  return corners
}
const span = (all: Vector[], axis: number) => {
  const own = all.map((p) => p[axis])
  return [Math.min(...own), Math.max(...own)]
}
const lengthOf = ({ line }: Curb) => line.slice(1).reduce((sum, p, i) => sum + Math.hypot(...metres(p, line[i])), 0)

describe('a curb', () => {
  it('is 15 cm wide on its high side, as high as measured, with its foot in the ground', () => {
    const line = [at(0, 0), at(10, 0)]
    const left = drawn(made(line, { height: 0.13 }))
    expect(left.length % 3).toBe(0)
    expect(left.flat().every(Number.isFinite)).toBe(true)
    for (const [axis, low, high] of [
      [0, 0, 10],
      [1, 0, CURB_WIDTH],
      [2, -0.3, 0.13],
    ]) {
      expect(span(left, axis)[0]).toBeCloseTo(low, 3)
      expect(span(left, axis)[1]).toBeCloseTo(high, 3)
    }
    expect(span(drawn(made(line, { high: 'right' })), 1)[0]).toBeCloseTo(-CURB_WIDTH, 3)
    // A floor's drawing has no ground to hide the foot.
    expect(span(drawn(made(line), 0), 2)[0]).toBe(0)
  })

  it('is 60 cm wide round its line for a barrier block', () => {
    const block = drawn(made([at(0, 0), at(2.4, 0)], { kind: 'block', height: 0.7 }))
    expect(span(block, 1)[0]).toBeCloseTo(-BLOCK_WIDTH / 2, 3)
    expect(span(block, 1)[1]).toBeCloseTo(BLOCK_WIDTH / 2, 3)
    expect(span(block, 2)[1]).toBeCloseTo(0.7)
    const box = drawn(made([at(0, 0), at(1.5, 0)], { kind: 'block', height: 0.7, width: 0.75 }))
    expect(span(box, 1)[1]).toBeCloseTo(0.375, 3)
  })

  it('follows ground that rises and falls, with a point every few metres', () => {
    const points = curbPoints(made([at(0, 0), at(40, 0)]))
    for (const [i, { at: to }] of points.slice(1).entries())
      expect(Math.hypot(...metres(to, points[i].at))).toBeLessThanOrEqual(CURB_STEP + 0.001)
    const hump = (place: XY) => 0.8 * Math.sin(metres(place)[0] / 8)
    const tops = drawn(made([at(0, 0), at(40, 0)]), 0.6, hump).filter(([x, , up]) => up > hump(at(x, 0)))
    for (const [x, , up] of tops) expect(up - hump(at(x, 0))).toBeCloseTo(0.15, 3)
  })

  it('keeps its width round a corner and closes a ring', () => {
    const ring = [at(0, 0), at(6, 0), at(6, 6), at(0, 6), at(0, 0)]
    const all = drawn(made(ring))
    // Drawn anticlockwise, so its left is inside.
    expect(span(all, 0).map((n) => Math.round(n * 1000) / 1000)).toEqual([0, 6])
    expect(all.some(([x, y]) => Math.hypot(x - CURB_WIDTH, y - CURB_WIDTH) < 0.002)).toBe(true)
  })

  it('comes down from the curb beside it to a low stretch', () => {
    const before = made([at(-9, 0), at(0, 0)], { id: 'before' })
    const low = made([at(0, 0), at(4, 0)], { kind: 'low', height: 0.02 })
    const heights = curbPoints(low, [before, low]).map(({ at: place, height }) => [metres(place)[0], height])
    expect(heights[0][1]).toBe(0.15)
    expect(heights.filter(([x]) => x > 0.69).every(([, height]) => Math.abs(height - 0.02) < 1e-6)).toBe(true)
    expect(curbPoints(low).every(({ height }) => height === 0.02)).toBe(true)
  })
})

describe('campus-curbs.json', () => {
  it('has curbs of kinds that can be drawn, each once', () => {
    expect(raw.format).toBe('campus-curbs')
    expect(new Set(curbs.map(({ id }) => id)).size).toBe(curbs.length)
    for (const curb of curbs) {
      const { id, kind, paint, height, high, line } = curb
      expect(curbKinds, id).toContain(kind)
      if (paint) expect(curbPaints, id).toContain(paint)
      expect(['left', 'right'], id).toContain(high)
      expect(height, id).toBeGreaterThanOrEqual(0)
      expect(height, id).toBeLessThanOrEqual(kind === 'block' ? 0.9 : 0.6)
      expect(line.length, id).toBeGreaterThan(1)
      expect(lengthOf(curb), id).toBeGreaterThan(0.3)
      if (kind === 'block') expect(lengthOf(curb), id).toBeLessThan(3.2)
      for (const [lng, lat] of line) {
        expect(Math.abs(lng + 122.8138), id).toBeLessThan(0.012)
        expect(Math.abs(lat - 53.8918), id).toBeLessThan(0.007)
      }
    }
  })

  it('stays small, as a file and as shapes', () => {
    expect(readFileSync(new URL('./campus-curbs.json', import.meta.url)).length).toBeLessThan(150_000)
    // Six numbers of four bytes for a corner.
    const bytes = curbs.reduce((sum, curb) => sum + drawn(curb, 0.6, () => 0, curbs).length * 24, 0)
    expect(bytes).toBeLessThan(1_500_000)
    expect(
      curbs
        .flatMap((curb) => drawn(curb, 0.6, () => 0, curbs))
        .flat()
        .every(Number.isFinite),
    ).toBe(true)
  })
})
