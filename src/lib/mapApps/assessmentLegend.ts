import { formatCompactCurrency } from '../format'
import { stopColor } from '../valueBands'

/** Value-to-color stops for the assessed value choropleth. */
export const VALUE_STOPS: [number, string][] = [
  [0, '#eff6ff'],
  [100_000, '#bfdbfe'],
  [200_000, '#93c5fd'],
  [350_000, '#60a5fa'],
  [500_000, '#3b82f6'],
  [750_000, '#2563eb'],
  [1_000_000, '#1d4ed8'],
  [2_000_000, '#1e3a8a'],
  [5_000_000, '#172554'],
]

// The stepped web scale uses inclusive upper bounds and clamps values above its final stop.
const thresholds = VALUE_STOPS.map(([amount]) => formatCompactCurrency(amount))
export const assessmentBands = VALUE_STOPS.map(([, color], i) => ({
  color,
  label:
    i === 0
      ? thresholds[0]
      : i === VALUE_STOPS.length - 1
        ? '> ' + thresholds[i - 1]
        : '> ' + thresholds[i - 1] + ' – ' + thresholds[i],
}))
export function assessmentBand(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return -1
  const color = stopColor(VALUE_STOPS, value)
  return assessmentBands.findIndex((band) => band.color === color)
}
