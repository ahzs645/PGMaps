import { useMemo } from 'react'
import { scoreScale } from '../lib/scoreScale'
import { getWalkabilityReportMiColor, type ScorePaletteProfile } from '../constants'
import { computeCorrelation, strongestPairs, type CorrelationResult, type StrongestPairs } from '../lib/correlation'
import { correlationColors, densityColors, withNoDataColor } from '../lib/lensColors'
import type { CorrelateVisStyle } from '../lib/labs'
import type { RegionMetricRow } from '../lib/scoring'
import type { ScoreSpread } from '../lib/scoreSummaries'
import type { ScoredBoundaryRegion, ScoreMethodSettings, ScoreMetricKey, ScoreMetricRangeMap } from '../types'

export interface ScoreBuilderMapColorsOptions {
  correlateMode: boolean
  correlateMetricX: ScoreMetricKey
  correlateMetricY: ScoreMetricKey
  correlateVisStyle: CorrelateVisStyle
  densityMode: boolean
  densityMetric: ScoreMetricKey
  regionMetricRows: RegionMetricRow[]
  metricRanges: ScoreMetricRangeMap
  scoredRegions: ScoredBoundaryRegion[]
  scorePaletteProfile: ScorePaletteProfile
  visualOutput: ScoreMethodSettings['visualOutput']
  mapColorScale: ScoreMethodSettings['mapColorScale']
  scoreSpread: ScoreSpread
  canUseWalkabilitySourceSurface: boolean
  showWalkabilitySourceSurface: boolean
}

/**
 * Resolves the per-region fill colors for whichever map lens is active
 * (correlate, density, walkability MI bands, or the regular score palette),
 * plus the correlation statistics backing the correlate lens.
 */
export function useScoreBuilderMapColors({
  correlateMode,
  correlateMetricX,
  correlateMetricY,
  correlateVisStyle,
  densityMode,
  densityMetric,
  regionMetricRows,
  metricRanges,
  scoredRegions,
  scorePaletteProfile,
  visualOutput,
  mapColorScale,
  scoreSpread,
  canUseWalkabilitySourceSurface,
  showWalkabilitySourceSurface,
}: ScoreBuilderMapColorsOptions) {
  const correlationResult = useMemo<CorrelationResult>(() => {
    if (!correlateMode) return { stats: null, points: [], residualMaxAbs: 0, residualScale: 0 }
    return computeCorrelation(regionMetricRows, correlateMetricX, correlateMetricY)
  }, [correlateMode, correlateMetricX, correlateMetricY, regionMetricRows])

  const correlationTopPairs = useMemo<StrongestPairs>(() => {
    if (!correlateMode) return { pairs: [], compared: 0 }
    return strongestPairs(regionMetricRows)
  }, [correlateMode, regionMetricRows])

  const correlateRegionFillColors = useMemo(
    () =>
      correlateMode ? withNoDataColor(regionMetricRows, correlationColors(correlateVisStyle, correlationResult)) : null,
    [correlateMode, correlateVisStyle, correlationResult, regionMetricRows],
  )
  const densityRegionFillColors = useMemo(
    () =>
      densityMode
        ? withNoDataColor(regionMetricRows, densityColors(densityMetric, metricRanges, regionMetricRows))
        : null,
    [densityMode, densityMetric, metricRanges, regionMetricRows],
  )

  const walkabilityBoundaryRegionFillColors = useMemo<Record<string, string> | null>(() => {
    if (!canUseWalkabilitySourceSurface || showWalkabilitySourceSurface) return null
    const colors: Record<string, string> = {}
    for (const region of scoredRegions) {
      colors[region.region.id] = getWalkabilityReportMiColor(region.score)
    }
    return colors
  }, [canUseWalkabilitySourceSurface, scoredRegions, showWalkabilitySourceSurface])

  const scoreRegionFillColors = useMemo<Record<string, string> | null>(() => {
    // Binned output is always absolute (fixed 0-20/20-40/... bands via each region's scoreColor fallback).
    if (visualOutput === 'binned') return null
    const colors: Record<string, string> = {}
    const scale = scoreScale(scorePaletteProfile, { mapColorScale, visualOutput }, scoreSpread)
    for (const region of scoredRegions) colors[region.region.id] = scale.color(region.score)
    return colors
  }, [visualOutput, mapColorScale, scoredRegions, scorePaletteProfile, scoreSpread])

  const mapRegionFillColors = correlateMode
    ? correlateRegionFillColors
    : densityMode
      ? densityRegionFillColors
      : (walkabilityBoundaryRegionFillColors ?? scoreRegionFillColors)

  return { correlationResult, correlationTopPairs, mapRegionFillColors }
}
