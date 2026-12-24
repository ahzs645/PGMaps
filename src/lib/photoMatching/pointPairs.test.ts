import { describe, expect, it } from 'vitest'

import { NO_PAIRS, pairsInSolve, readPairs, withoutPair, withPair, withPairOn, withPixel } from './pointPairs'

const at = (x: number) => ({ pixel: [x, 20] as [number, number], lng: 0.001 * x, lat: 0.002, elevation: 5 })
const three = [1, 2, 3].reduce((kept, x) => withPair(kept, at(x)), NO_PAIRS)

describe('paired points', () => {
  it('never gives a new point the name of one still there', () => {
    const kept = withPair(withoutPair(three, 'p2'), at(4))
    expect(kept.pairs.map((pair) => pair.id)).toEqual(['p1', 'p3', 'p4'])
  })

  it('leaves a point out of the solve as a check, and forgets that with the point', () => {
    const off = withPairOn(withPairOn(three, 'p2', false), 'p2', false)
    expect(off.off).toEqual(['p2'])
    expect(pairsInSolve(off).map((pair) => pair.id)).toEqual(['p1', 'p3'])
    expect(withoutPair(off, 'p2').off).toEqual([])
    expect(withPairOn(off, 'p2', true).off).toEqual([])
  })

  it('moves a mark and leaves its place in the scene', () => {
    const [, moved] = withPixel(three, 'p2', [9, 9]).pairs
    expect(moved).toEqual({ ...three.pairs[1], pixel: [9, 9] })
    expect(three.pairs[1].pixel).toEqual([2, 20])
  })

  it('reads back what it kept, leaving out points that do not read', () => {
    const kept = withPairOn(three, 'p3', false)
    expect(readPairs(JSON.parse(JSON.stringify(kept)))).toEqual(kept)
    const [first] = kept.pairs
    const damaged = {
      pairs: [first, first, { ...first, id: 'a', lat: 91 }, { ...first, id: 'b', pixel: [1] }, null, { id: 'c' }],
      off: ['p1', 'gone', 4],
    }
    expect(readPairs(damaged)).toEqual({ pairs: [first], off: ['p1'] })
    for (const nothing of [null, 'x', {}, { pairs: [] }, { pairs: [{}] }]) expect(readPairs(nothing)).toBeNull()
  })
})
