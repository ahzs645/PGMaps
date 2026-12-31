import { describe, expect, it } from 'vitest'
import { heatmapsBeneathPoints } from './DensityLayer'

describe('heatmapsBeneathPoints', () => {
  it('moves a heatmap switched on after the points to below the first of them', () => {
    expect(
      heatmapsBeneathPoints(['water', 'clusters-a', 'unclustered-point-a', 'clusters-b', 'heatmap-layer-x', 'labels']),
    ).toEqual({ move: ['heatmap-layer-x'], before: 'clusters-a' })
  })

  it('leaves the order alone when the heatmap is already below, or there are no points', () => {
    expect(heatmapsBeneathPoints(['heatmap-layer-x', 'clusters-a'])).toBeUndefined()
    expect(heatmapsBeneathPoints(['water', 'heatmap-layer-x'])).toBeUndefined()
  })
})
