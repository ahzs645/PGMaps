import { HEATMAP_COLOR_RAMPS } from '@pgmaps/geo-toolkit/map/map-styles'

/** The water heatmap on both clients. A notice counts for eight; on the web a facility also counts its samples. */
export const NOTICE_WEIGHT = 8
export const waterWeightStops = [1, 0.2, 50, 1] as const
export const waterDensity = {
  intensityStops: [
    [8, 0.6],
    [11, 1.1],
    [14, 1.7],
  ],
  radiusStops: [
    [8, 14],
    [11, 26],
    [14, 42],
  ],
  opacity: [
    [8, 0.45],
    [14, 0.72],
  ],
  colorRamp: HEATMAP_COLOR_RAMPS.air,
} as const
