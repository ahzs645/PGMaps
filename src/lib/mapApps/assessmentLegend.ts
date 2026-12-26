import type { ColorMetric } from '../../maps/bcassessment/types'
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

/** Year-built color stops (older = warmer, newer = cooler). */
export const YEAR_STOPS: [number, string][] = [
  [1900, '#dc2626'],
  [1940, '#f97316'],
  [1960, '#eab308'],
  [1980, '#22c55e'],
  [2000, '#06b6d4'],
  [2010, '#3b82f6'],
  [2020, '#8b5cf6'],
]

// The stepped scales use inclusive upper bounds and clamp past their final
// stop. Mobile and the web row view show ranges, the narrow strip shows caps.
function assessmentScale(stops: [number, string][], format: (n: number) => string) {
  const thresholds = stops.map(([value]) => format(value))
  const bands = stops.map(([, color], i) => ({
    color,
    label:
      i === 0
        ? thresholds[0]
        : i === stops.length - 1
          ? '> ' + thresholds[i - 1]
          : '> ' + thresholds[i - 1] + ' – ' + thresholds[i],
  }))
  return { bands, thresholds, labels: thresholds.map((label, i) => (i === stops.length - 1 ? bands[i].label : label)) }
}
const valueScale = assessmentScale(VALUE_STOPS, formatCompactCurrency)
const yearScale = assessmentScale(YEAR_STOPS, String)
export const assessmentBands = valueScale.bands
const titles: Record<ColorMetric, string> = {
  totalAssessed: 'Assessed Value',
  totalLand: 'Land Value',
  totalBuilding: 'Building Value',
  yearBuilt: 'Year Built',
}
export function assessmentLegend(metric: ColorMetric = 'totalAssessed', average = false) {
  return {
    ...(metric === 'yearBuilt' ? yearScale : valueScale),
    title: (average ? 'Avg ' : '') + (titles[metric] ?? titles.totalAssessed),
  }
}

export function assessmentBand(value: number | null | undefined, metric: ColorMetric = 'totalAssessed') {
  if (value == null || !Number.isFinite(value)) return -1
  const built = metric === 'yearBuilt'
  const color = stopColor(built ? YEAR_STOPS : VALUE_STOPS, value)
  return (built ? yearScale : valueScale).bands.findIndex((band) => band.color === color)
}
