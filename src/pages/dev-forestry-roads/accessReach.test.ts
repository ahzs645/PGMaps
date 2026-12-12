import { describe, it, expect } from 'vitest'
import { accessReach } from './accessReach'
import type { Coordinate, ContextFeature } from './types'

const identity = (point: Coordinate) => point
const input = {
  block: {
    type: 'Polygon' as const,
    coordinates: [
      [
        [0, 0],
        [1200, 0],
        [1200, 200],
        [0, 200],
        [0, 0],
      ],
    ],
  },
  ground: { elevationAt: () => 500 },
  toGrid: identity,
  toLonLat: identity,
  resolutionM: 1,
  context: [] as ContextFeature[],
  routes: [
    {
      coordinates: [
        [0, 100],
        [600, 100],
      ] as Coordinate[],
    },
    {
      coordinates: [
        [600, 0],
        [600, 100],
      ] as Coordinate[],
    },
  ],
}

describe('block access skid screen', () => {
  it('measures only the part served by each individual line and counts missing ground separately', async () => {
    const [long, short] = await accessReach(input)
    expect(long.coveredShare).toBeGreaterThan(short.coveredShare)
    expect(long.coveredShare).toBeLessThan(0.85)
    expect(short.coveredShare).toBeGreaterThan(0.5)
    const [unknown] = await accessReach({ ...input, ground: { elevationAt: () => NaN } })
    expect(unknown.unknownShare).toBe(1)
    expect(unknown.coveredShare).toBe(0)
  })

  it('stops at mapped streams and never counts a host outside the block', async () => {
    const stream: ContextFeature = {
      id: 'stream',
      kind: 'stream',
      name: 'Crossing',
      geometry: {
        type: 'LineString',
        coordinates: [
          [700, 0],
          [700, 200],
        ],
      },
    }
    const [first, off] = await accessReach({
      ...input,
      context: [stream],
      routes: [
        input.routes[0],
        {
          coordinates: [
            [-10, 100],
            [-10, 200],
          ],
        },
      ],
    })
    expect(first.coveredShare).toBeCloseTo(700 / 1200, 1)
    expect(off.coveredShare).toBe(0)
  })

  it('honours cancellation and refuses a grid finer than very coarse ground', async () => {
    await expect(accessReach(input, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
    await expect(accessReach({ ...input, resolutionM: 75 })).rejects.toThrow(/skid grid/)
  })
})
