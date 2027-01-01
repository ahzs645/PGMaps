import { HEATMAP_COLOR_RAMPS } from '@pgmaps/geo-toolkit/map/map-styles'

// One point per station. Correction settings change the reading, never the weight.
export const monitorDensity = {
  intensityStops: [
    [0, 0.4],
    [9, 1.2],
  ],
  radiusStops: [
    [0, 8],
    [9, 26],
  ],
  opacity: [
    [0, 0.65],
    [9, 0.9],
  ],
  colorRamp: HEATMAP_COLOR_RAMPS.air,
} as const
