import { buildHeatmapRamp } from '@pgmaps/geo-toolkit/map/map-styles'
import type { Density } from './densityBalance'

/** Explorer's heatmap on both clients: one per layer, each in its own colours and on its own scale. */
export function explorerDensity(colors: readonly [string, string, string, string]): Density {
  return {
    intensityStops: [
      [0, 0.3],
      [9, 1],
    ],
    radiusStops: [
      [0, 6],
      [9, 22],
    ],
    opacity: 0.6,
    colorRamp: buildHeatmapRamp([...colors]),
  }
}
