import { getChoroplethColor } from '@pgmaps/geo-toolkit/map/map-styles'
import type { CorrelationResult } from './correlation'
import { buildBivariateBreaks, getBivariateColor, getResidualColor } from './correlationColors'
import type { CorrelateVisStyle } from './labs'
import type { RegionMetricRow } from './scoring'
import type { ScoreMetricKey, ScoreMetricRangeMap } from '../types'

export function correlationColors(
  correlateVisStyle: CorrelateVisStyle,
  correlationResult: CorrelationResult,
): Record<string, string> {
  if (!correlationResult.points.length) return {}
  if (correlateVisStyle === 'residual') {
    const colors: Record<string, string> = {}
    for (const point of correlationResult.points) {
      colors[point.regionId] = getResidualColor(point.residual, correlationResult.residualScale)
    }
    return colors
  }
  const xs = correlationResult.points.map((point) => point.x)
  const ys = correlationResult.points.map((point) => point.y)
  const breaks = buildBivariateBreaks(xs, ys)
  const colors: Record<string, string> = {}
  for (const point of correlationResult.points) {
    colors[point.regionId] = getBivariateColor(point.x, point.y, breaks)
  }
  return colors
}

export function densityColors(
  densityMetric: ScoreMetricKey,
  metricRanges: ScoreMetricRangeMap,
  regionMetricRows: RegionMetricRow[],
): Record<string, string> {
  const range = metricRanges[densityMetric]
  if (!range || range.max <= range.min) return {}
  const colors: Record<string, string> = {}
  for (const row of regionMetricRows) {
    const value = row.metrics[densityMetric]
    colors[row.region.id] = getChoroplethColor(value, range.min, range.max, 'amber')
  }
  return colors
}
