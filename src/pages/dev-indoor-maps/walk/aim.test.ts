import { describe, expect, it } from 'vitest'
import { aimed, firstHit } from './aim'
import type { Place } from './footing'

const north = { eye: [0, 1.6, 0] as Place, bearing: 0, pitch: 0 }
/** An upright wall across the way north, `far` metres off. */
const wall = (far: number, clear?: number) => ({
  positions: new Float32Array([-5, -5, -far, 5, -5, -far, 5, 5, -far, -5, 5, -far]),
  indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  ...(clear && { clear }),
})

describe('what is under a finger', () => {
  it('looks straight ahead in the middle, and to the right and up off it', () => {
    const middle = aimed(north, { x: 0.5, y: 0.5 }, 1.5, 62)
    expect(middle[2]).toBeCloseTo(-1)
    const corner = aimed(north, { x: 1, y: 0 }, 1, 90)
    corner.forEach((value, k) => expect(value).toBeCloseTo([1, 1, -1][k] / Math.sqrt(3)))
    expect(aimed({ ...north, bearing: 90 }, { x: 0.5, y: 0.5 }, 1, 62)[0]).toBeCloseTo(1)
  })
  it('stops at the nearest wall, through glass, and tells the way into it', () => {
    const hit = firstHit([wall(8), wall(3, 0.4), wall(5)], north.eye, [0, 0, -1])!
    expect(hit.at[2]).toBeCloseTo(-5)
    expect(hit.facing[2]).toBeCloseTo(-1)
  })
  it('is nothing in the sky or behind', () => {
    expect(firstHit([wall(5)], north.eye, [0, 1, 0])).toBeUndefined()
    expect(firstHit([wall(5)], north.eye, [0, 0, 1])).toBeUndefined()
  })
})
