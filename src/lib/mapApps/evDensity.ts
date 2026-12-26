/** The charger heatmap on both clients. One point per station. */
export const evDensity = {
  intensityStops: [
    [0, 0.7],
    [5, 1.1],
    [10, 1.5],
  ],
  radiusStops: [
    [0, 6],
    [5, 18],
    [10, 30],
  ],
  opacity: 0.78,
  colorRamp: [
    [0, 'rgba(14, 165, 233, 0)'],
    [0.2, '#67e8f9'],
    [0.5, '#22c55e'],
    [0.8, '#fde047'],
    [1, '#f97316'],
  ],
} as const
