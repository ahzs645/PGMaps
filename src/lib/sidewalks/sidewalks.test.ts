import { describe, expect, it } from 'vitest'
import { gradePieces } from './grade'
import { metresByVerdict, TRAVELLERS, verdictOf } from './travellers'
import type { Piece, Walk } from './types'

const none = (heights: number[]) => heights.map(() => false)
/** Heights a metre apart from grades in percent, each for so many metres. */
const climb = (...parts: [number, number][]) =>
  parts.reduce(
    (heights, [grade, metres]) => {
      for (let i = 0; i < metres; i++) heights.push(heights.at(-1)! + grade / 100)
      return heights
    },
    [100],
  )

describe('grade pieces', () => {
  it('keeps one steepness in one piece', () => {
    const heights = climb([3, 40])
    expect(gradePieces(heights, none(heights))).toEqual([{ from: 0, to: 40, grade: expect.closeTo(3) }])
  })
  it('does not count a bump shorter than 12 m, and counts a longer climb', () => {
    const bump = climb([0, 30], [20, 2], [0, 30])
    expect(gradePieces(bump, none(bump)).map(({ grade }) => Math.round(grade!))).toEqual([3])
    const long = climb([0, 30], [10, 20], [0, 30])
    const steep = gradePieces(long, none(long)).filter(({ grade }) => grade! > 8.33)
    expect(steep).toHaveLength(1)
    expect(steep[0].grade).toBeCloseTo(10)
    expect(steep[0].to - steep[0].from).toBeGreaterThanOrEqual(20)
  })
  it('gives no grade on a bridge, and does not blame the path beside it', () => {
    const heights = climb([0, 30], [-60, 10], [60, 10], [0, 30])
    const bridge = heights.map((_, i) => i >= 30 && i <= 50)
    const pieces = gradePieces(heights, bridge)
    expect(pieces.map(({ why }) => why)).toEqual([undefined, 'bridge', undefined])
    expect(pieces[0].grade).toBeCloseTo(0)
  })
  it('sets aside ground too steep to be a path', () => {
    const heights = climb([1, 30], [45, 20], [1, 30])
    const pieces = gradePieces(heights, none(heights))
    expect(pieces.map(({ why }) => why)).toEqual([undefined, 'steep', undefined])
    expect(pieces[0].grade).toBeCloseTo(1)
  })
  it('measures a path shorter than 12 m over its length', () => {
    const heights = climb([6, 8])
    expect(gradePieces(heights, none(heights))[0].grade).toBeCloseTo(6)
    expect(gradePieces([100], [false])).toEqual([])
  })
  it('leaves missing ground out', () => {
    const heights = climb([2, 40]).map((height, i) => (i > 15 && i < 18 ? NaN : height))
    const pieces = gradePieces(heights, none(heights))
    expect(pieces.map(({ why }) => why)).toEqual([undefined, 'gap', undefined])
  })
})

describe('verdicts', () => {
  const [chair, powered, stroller] = TRAVELLERS
  const walk: Walk = {
    id: '1',
    kind: 'sidewalk',
    name: '',
    width: 1.8,
    surface: 'Concrete',
    built: null,
    surveyed: true,
  }
  const piece: Piece = { walk: 0, metres: 100, grade: 2, people: 0, stops: 0, center: [0, 0] }
  it('takes the worst thing recorded', () => {
    expect(verdictOf(piece, walk, chair)).toEqual({ verdict: 'clear' })
    expect(verdictOf({ ...piece, grade: 9 }, walk, chair)).toEqual({ verdict: 'barrier', reason: 'grade' })
    expect(verdictOf({ ...piece, grade: 9 }, walk, powered)).toEqual({ verdict: 'harder', reason: 'grade' })
    expect(verdictOf({ ...piece, grade: 6 }, { ...walk, width: 1 }, chair).reason).toBe('width')
    expect(verdictOf(piece, { ...walk, width: 1 }, stroller).verdict).toBe('harder')
  })
  it('says unknown rather than clear where nothing was measured', () => {
    const bridge: Piece = { ...piece, grade: null, why: 'bridge' }
    expect(verdictOf(bridge, walk, chair)).toEqual({ verdict: 'unknown', reason: 'bridge' })
    expect(verdictOf(piece, { ...walk, width: null }, chair)).toEqual({ verdict: 'unknown', reason: 'nowidth' })
    expect(verdictOf(bridge, { ...walk, width: 1 }, chair).verdict).toBe('barrier')
  })
  it('adds up the metres', () => {
    const metres = metresByVerdict([piece, { ...piece, grade: 6, metres: 40 }], [walk], chair)
    expect(metres).toEqual({ barrier: 0, harder: 40, unknown: 0, clear: 100 })
  })
})
