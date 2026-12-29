import type { BoundarySource, RegionLevel } from '@/maps/airquality/types'
import { SCORE_METRICS, SCORE_PRESETS, getScoreDataSourcesForWeights } from '../constants'
import type { ScoreDataSource, ScoreMetricWeightMap, ScorePreset } from '../types'

export function scoreDataSourcesEqual(a: ScoreDataSource[], b: ScoreDataSource[]): boolean {
  if (a.length !== b.length) return false
  const bSet = new Set(b)
  return a.every((source) => bSet.has(source))
}

export function scoreWeightsEqual(a: ScoreMetricWeightMap, b: ScoreMetricWeightMap): boolean {
  return SCORE_METRICS.every((metric) => a[metric.key] === b[metric.key])
}

export function presetAppliesToBoundary(preset: ScorePreset, boundarySource: BoundarySource): boolean {
  if (preset.boundarySources) return preset.boundarySources.includes(boundarySource)

  const sources = getScoreDataSourcesForWeights(preset.weights)
  if (boundarySource === 'bcHealth') return sources.length === 1 && sources[0] === 'airQuality'
  if (boundarySource === 'cityPG' || boundarySource === 'cityCommunity') {
    const sourceSet = new Set(sources)
    const cityFriendlySources = new Set<ScoreDataSource>([
      'airQuality',
      'parks',
      'heatShade',
      'restaurants',
      'census',
      'crime',
      'transit',
      'deprivation',
    ])
    return sources.every((source) => cityFriendlySources.has(source)) && !sourceSet.has('bcAssessment')
  }
  return true
}

/** True when choosing the preset leaves the study area on screen as it is. */
export function presetKeepsStudyArea(presetKey: string, boundarySource: BoundarySource): boolean {
  const preset = SCORE_PRESETS.find((entry) => entry.key === presetKey)
  return !!preset && !preset.recommendedBoundarySource && presetAppliesToBoundary(preset, boundarySource)
}

const LOCAL_DETAIL_SOURCES: ReadonlySet<ScoreDataSource> = new Set<ScoreDataSource>([
  'heatShade',
  'bcAssessment',
  'crime',
  'transit',
  'walkability',
  'deprivation',
  'healthyPlanPg',
])

/**
 * Where a preset opens when the study area on screen is not one it covers: the Labs page, the Index
 * Lab and the generated project packages all read it here.
 */
export function presetStudyArea(preset: ScorePreset): { boundarySource: BoundarySource; boundaryLevel: RegionLevel } {
  if (preset.recommendedBoundarySource && preset.recommendedBoundaryLevel) {
    return { boundarySource: preset.recommendedBoundarySource, boundaryLevel: preset.recommendedBoundaryLevel }
  }
  if (preset.boundarySources?.includes('cityPG')) {
    return { boundarySource: 'cityPG', boundaryLevel: 'elementarySchoolCatchment' }
  }
  if (preset.boundarySources?.includes('cityCommunity')) {
    return { boundarySource: 'cityCommunity', boundaryLevel: 'communityPolygon' }
  }
  // Data the city keeps by address reads at dissemination areas; the rest is steadier by tract.
  const sources = getScoreDataSourcesForWeights(preset.weights)
  return {
    boundarySource: 'census',
    boundaryLevel: sources.some((source) => LOCAL_DETAIL_SOURCES.has(source)) ? 'da' : 'ct',
  }
}

export function getActivePresetKey(
  weights: ScoreMetricWeightMap,
  enabledDataSources: ScoreDataSource[],
  boundarySource: BoundarySource,
): string | null {
  const match = SCORE_PRESETS.find((preset) => {
    return (
      presetAppliesToBoundary(preset, boundarySource) &&
      scoreWeightsEqual(preset.weights, weights) &&
      scoreDataSourcesEqual(getScoreDataSourcesForWeights(preset.weights), enabledDataSources)
    )
  })
  return match?.key || null
}
