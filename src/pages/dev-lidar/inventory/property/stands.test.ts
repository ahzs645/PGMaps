import { describe, expect, it } from 'vitest'
import { area, grid, projected } from './grid'
import { cluster } from './stands'

describe('inventory stand boundaries', () => {
  it('closes hexagons clipped independently along an oblique Prince George block edge', () => {
    const shape = projected({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-122.741, 53.967],
            [-122.734, 53.967],
            [-122.734, 53.971],
            [-122.741, 53.971],
            [-122.741, 53.967],
          ],
        ],
      },
    })
    const cells = Array.from(grid(shape), ({ piece }, i) => ({
      shape: [piece],
      id: String(i),
      mix: {},
      ha: area([piece]) / 1e4,
      stand: '',
      summary: { values: { sph: 450, top: 19 } },
    }))
    const groups = cluster(cells, 100, 100)
    expect(groups).toHaveLength(1)
    expect(groups[0].shape).toHaveLength(1)
    expect(groups[0].shape[0]).toHaveLength(1)
    expect(Math.abs(area(groups[0].shape) - area(shape))).toBeLessThan(0.01)
    // A shared clipped vertex formerly had two different y coordinates, 1 ULP apart.
    for (const [x, y] of groups[0].shape[0][0]) {
      expect(x).toBe(+x.toFixed(6))
      expect(y).toBe(+y.toFixed(6))
    }
  })
})
