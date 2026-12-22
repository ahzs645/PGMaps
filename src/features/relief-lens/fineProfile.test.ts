import { describe, expect, it } from 'vitest'
import type { GroundWindow } from '@pgmaps/geo-toolkit/terrain/dem-grid'
import { fineGroundSampler, groundCellAt } from './fineProfile'

const bounds = [-122.76, 53.91, -122.74, 53.92] as const
/** 100 cells a side, each holding its own column number. */
const window = {
  width: 100,
  height: 100,
  bounds,
  elevations: Float32Array.from({ length: 10000 }, (_, i) => i % 100),
} as unknown as GroundWindow

describe('fine ground along a line', () => {
  it('finds the cell a place falls in', () => {
    expect(groundCellAt(window, -122.76, 53.92)[0]).toBeCloseTo(-0.5, 6)
    expect(groundCellAt(window, -122.76, 53.92)[1]).toBeCloseTo(-0.5, 6)
    expect(groundCellAt(window, -122.74, 53.91)[1]).toBeCloseTo(99.5, 6)
  })
  it('reads heights between cells', async () => {
    const heights = await fineGroundSampler(async () => window, 'x').sample([
      [-122.755, 53.915],
      [-122.745, 53.915],
    ])
    expect(heights[0]).toBeCloseTo(24.5, 4)
    expect(heights[1]).toBeCloseTo(74.5, 4)
  })
  it('refuses a line too long to be fine, and says when there is no ground', async () => {
    const sampler = fineGroundSampler(async () => null, 'x')
    await expect(
      sampler.sample([
        [-122.7, 53.9],
        [-122.6, 53.9],
      ]),
    ).rejects.toThrow('4 km')
    await expect(sampler.sample([[-122.7, 53.9]])).rejects.toThrow('no ground')
  })
})
