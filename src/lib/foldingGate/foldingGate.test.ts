import { describe, expect, it } from 'vitest'
import { GATE_SECONDS, gateFaces, gateMotion, gatePosts, trackLength, type FoldingGate } from './foldingGate'

/** Two metres, a quarter turn with a radius of 1.5 m, 1 m more, then a pocket of 1.5 m. */
const turn = Array.from({ length: 9 }, (_, i) => {
  const a = (i * Math.PI) / 16
  return [2 + 1.5 * Math.sin(a), 1.5 - 1.5 * Math.cos(a)]
})
const gate: FoldingGate = {
  track: [[0, 0], ...turn, [3.5, 4]],
  shut: [0, 5.35],
  folded: [5.45, 6.8],
  foot: 1,
  height: 3,
  panels: 24,
  bars: [1.5],
  wide: [10],
}
const widths = (open: number) => {
  const posts = gatePosts(gate, open)
  return posts.slice(1).map(({ at }, i) => Math.hypot(at[0] - posts[i].at[0], at[1] - posts[i].at[1]))
}

describe('a folding gate', () => {
  it('goes from jamb to pocket when it is shut, and is in the pocket when it is open', () => {
    expect(trackLength(gate.track)).toBeCloseTo(6.85, 2)
    const shut = gatePosts(gate, 0)
    expect(shut).toHaveLength(25)
    expect(Math.hypot(...(shut[0].at as [number, number]))).toBeLessThan(0.03)
    expect(Math.hypot(shut[24].at[0] - 3.5, shut[24].at[1] - 2.5)).toBeLessThan(0.04)
    for (const { at } of gatePosts(gate, 1)) {
      expect(at[1]).toBeGreaterThan(2.5)
      expect(Math.abs(at[0] - 3.5)).toBeLessThan(0.13)
    }
  })
  it('keeps the width of its panels all the way', () => {
    const wide = Math.hypot(5.35 / 24, 0.05)
    // On a curve the posts of one side stand a little closer than those of the other.
    for (const open of [0, 0.2, 0.5, 0.8, 1])
      for (const width of widths(open)) expect(Math.abs(width - wide)).toBeLessThan(0.03)
  })
  it('has the same faces in the same order however far it is open', () => {
    const [shut, half, open] = [0, 0.5, 1].map((by) => gateFaces(gate, by))
    expect(shut).toHaveLength(25 * 4 + 24 * (1 + 3 * 3))
    expect(half.map(({ part }) => part)).toEqual(shut.map(({ part }) => part))
    expect(open).toHaveLength(shut.length)
    for (const faces of [shut, half, open]) {
      const up = faces.flatMap(({ corners }) => corners.map(([, , h]) => h))
      expect(Math.min(...up)).toBeCloseTo(1.015)
      expect(Math.max(...up)).toBe(4)
      for (const { corners, normal } of faces) {
        expect(Math.hypot(...normal)).toBeCloseTo(1)
        const [a, b, c] = corners
        const flat =
          normal.reduce((sum, n, k) => sum + n * (b[k] - a[k]), 0) +
          normal.reduce((sum, n, k) => sum + n * (c[k] - b[k]), 0)
        expect(Math.abs(flat)).toBeLessThan(1e-9)
      }
    }
  })
})

describe('the way it moves', () => {
  it('takes its time, turns back from where it is, and can be there at once', () => {
    const motion = gateMotion()
    expect(motion.moving(0)).toBe(false)
    motion.toward(1, 1000)
    expect(motion.now(1000)).toBe(0)
    const half = 1000 + 500 * GATE_SECONDS
    expect(motion.now(half)).toBeCloseTo(0.5)
    expect(motion.moving(half)).toBe(true)
    motion.toward(0, half)
    expect(motion.now(half)).toBeCloseTo(0.5)
    expect(motion.now(half + 500 * GATE_SECONDS)).toBe(0)
    expect(motion.moving(half + 500 * GATE_SECONDS)).toBe(false)
    motion.toward(1, 9000, true)
    expect(motion.now(9000)).toBe(1)
    expect(motion.moving(9000)).toBe(false)
  })
})
