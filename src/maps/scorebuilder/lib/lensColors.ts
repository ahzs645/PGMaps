import { getChoroplethColor, NULL_COLOR } from '@pgmaps/geo-toolkit/map/map-styles'
import type { CorrelationResult } from './correlation'
import { buildBivariateBreaks, getBivariateColor, getResidualColor } from './correlationColors'
import type { CorrelateVisStyle } from './labs'
import type { RegionMetricRow } from './scoring'
import type { ScoreMetricKey, ScoreMetricRangeMap } from '../types'

/**
 * A lens colours every region. One without a value gets the no-data colour, because the map would
 * otherwise fall back to the region's index colour, which these labs do not show.
 */
export function withNoDataColor(rows: RegionMetricRow[], colors: Record<string, string>): Record<string, string> {
  return Object.fromEntries(rows.map(({ region }) => [region.id, colors[region.id] ?? NULL_COLOR]))
}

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
  if (!range) return {}
  const colors: Record<string, string> = {}
  for (const row of regionMetricRows) {
    const value = row.metrics[densityMetric]
    colors[row.region.id] = getChoroplethColor(value, range.min, range.max, 'amber')
  }
  return colors
}
