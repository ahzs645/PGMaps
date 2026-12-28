import { describe, expect, it } from 'vitest'
import { seededRandom } from './seededRandom'

const draw = (seed: number, count: number) => Array.from({ length: count }, seededRandom(seed))

describe('seededRandom', () => {
  it('keeps the numbers saved maps, posters and stands were drawn with', () => {
    // mulberry32's published sequence for seed 1.
    expect(draw(1, 3).map((n) => Math.round(n * 2 ** 32))).toEqual([2693262067, 11749833, 2265367787])
  })

  it('repeats for a seed, differs between seeds, and stays in [0, 1)', () => {
    expect(draw(20_261_118, 50)).toEqual(draw(20_261_118, 50))
    expect(draw(1, 5)).not.toEqual(draw(2, 5))
    expect(draw(0, 5000).every((n) => n >= 0 && n < 1)).toBe(true)
  })

  it('reads a negative seed as its 32 bits', () => {
    expect(draw(-1, 4)).toEqual(draw(0xffffffff, 4))
  })
})
