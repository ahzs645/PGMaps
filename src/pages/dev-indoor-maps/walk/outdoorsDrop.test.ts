import { describe, expect, it } from 'vitest'
import { dropAt } from './outdoorsDrop'

describe('how far the outdoors goes down for someone inside', () => {
  const drop = {
    usual: -0.5,
    doors: [
      [0, 0, 1],
      [20, 0, 0.2],
    ],
  } as Parameters<typeof dropAt>[0]
  it('meets the floor at each door, and is in between on the way from one to the other', () => {
    expect(dropAt(drop, 0, 0)).toBeCloseTo(1)
    expect(dropAt(drop, 20, 0)).toBeCloseTo(0.2)
    const middle = dropAt(drop, 10, 0)
    expect(middle).toBeGreaterThan(0.2)
    expect(middle).toBeLessThan(1)
  })
  it('is the usual one far from every door', () => {
    expect(dropAt(drop, 400, 0)).toBeCloseTo(-0.5, 1)
    expect(dropAt({ usual: 0.3, doors: [] }, 5, 5)).toBeCloseTo(0.3)
  })
})
