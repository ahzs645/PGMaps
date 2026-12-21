import { scoreProjectRegions } from '../lib/scoreProjectRegions'
import { visibleRankings } from '../lib/visibleRankings'
import { useCallback, useMemo } from 'react'
import type { RegionLevel } from '@/maps/airquality'
import { SCORE_BUILDER_EXAMPLES, SCORE_PALETTE_PROFILES, SCORE_PRESETS, getScorePaletteProfile } from '../constants'
import { computePopulationWeightedEquitySummary, type PopulationWeightedEquitySummary } from '../lib/populationSummary'
import { getActivePresetKey, scoreDataSourcesEqual, scoreWeightsEqual } from '../lib/presets'
import { getScoreDrivers } from '../lib/scoreDrivers'
import { clampScore, type MetricValueListMap, type RegionMetricRow } from '../lib/scoring'
import { buildScoreBandSummary, summarizeScores } from '../lib/scoreSummaries'
import {
  REFERENCE_PRESET,
  rankedWithAudit,
  rankedWithConfidence,
  rankForTrials,
  perturbedTrialWeights,
  scenarioComparisonOf,
  stressTestRegions,
  type RankRegions,
  type TrialRegion,
} from '../lib/scoreTrials'
import { computeMedian } from '../lib/spatial'
import {
  METRIC_CATEGORY_LABELS,
  MINIMUM_DATA_COVERAGE,
  type RobustnessResult,
  type ScenarioComparison,
  type ScoreComponentSummary,
  type ScoredBoundaryRegion,
  type ScoreMetricDefinition,
  type ScoreMetricRangeMap,
  type ScoreMetricWeightMap,
} from '../types'
import type { ScoreBuilderControlState } from './scoreBuilderReducer'
import { scoreEquation } from '@/lib/mapApps/labReport'

/** The Robustness tab lists this many regions; every ranked region is still tested. */
const ROBUSTNESS_LISTED_REGIONS = 12

export interface ScoreBuilderResultsOptions {
  control: ScoreBuilderControlState
  selectedRegionLevel: RegionLevel
  activeMetricDefinitions: ScoreMetricDefinition[]
  regionMetricRows: RegionMetricRow[]
  metricRanges: ScoreMetricRangeMap
  metricValueLists: MetricValueListMap
}

/**
 * Turns the aggregated region metric rows into scored, ranked, filtered results plus
 * all derived analysis (equity, robustness, scenario comparison, density summaries)
 * and the active preset/example/palette resolution.
 */
export function useScoreBuilderResults({
  control,
  selectedRegionLevel,
  activeMetricDefinitions,
  regionMetricRows,
  metricRanges,
  metricValueLists,
}: ScoreBuilderResultsOptions) {
  const {
    weights,
    methodSettings,
    enabledDataSources,
    boundarySource,
    activeExampleKey,
    scoreFilters,
    searchQuery,
    selectedRegionId,
    regionInsightRegionId,
    comparisonIds,
    densityMetric,
  } = control

  const activePresetKey = useMemo(() => {
    return getActivePresetKey(weights, enabledDataSources, boundarySource)
  }, [boundarySource, enabledDataSources, weights])

  const inferredExampleKey = useMemo(() => {
    const match = SCORE_BUILDER_EXAMPLES.find(
      (example) =>
        example.boundarySource === boundarySource &&
        example.boundaryLevel === selectedRegionLevel &&
        scoreDataSourcesEqual(example.dataSources, enabledDataSources) &&
        scoreWeightsEqual(example.weights, weights),
    )
    return match?.key || null
  }, [boundarySource, enabledDataSources, selectedRegionLevel, weights])

  const resolvedExampleKey = activeExampleKey || inferredExampleKey

  const paletteExampleKey = useMemo(() => {
    if (resolvedExampleKey) return resolvedExampleKey
    const exactMatch = SCORE_BUILDER_EXAMPLES.find(
      (example) =>
        scoreDataSourcesEqual(example.dataSources, enabledDataSources) && scoreWeightsEqual(example.weights, weights),
    )
    if (exactMatch) return exactMatch.key
    const sourceMatch = SCORE_BUILDER_EXAMPLES.find(
      (example) =>
        example.boundarySource === boundarySource &&
        example.boundaryLevel === selectedRegionLevel &&
        scoreDataSourcesEqual(example.dataSources, enabledDataSources),
    )
    return sourceMatch?.key || null
  }, [boundarySource, enabledDataSources, resolvedExampleKey, selectedRegionLevel, weights])

  const scorePaletteProfile = useMemo(() => {
    if (methodSettings.paletteOverride) return SCORE_PALETTE_PROFILES[methodSettings.paletteOverride]
    return getScorePaletteProfile(activePresetKey, paletteExampleKey)
  }, [activePresetKey, methodSettings.paletteOverride, paletteExampleKey])

  const activePreset = useMemo(
    () => SCORE_PRESETS.find((preset) => preset.key === activePresetKey) || null,
    [activePresetKey],
  )

  const activeExample = useMemo(
    () => SCORE_BUILDER_EXAMPLES.find((example) => example.key === resolvedExampleKey) || null,
    [resolvedExampleKey],
  )

  const scoreRows = useCallback(
    (weightMap: ScoreMetricWeightMap, settings = methodSettings): ScoredBoundaryRegion[] => {
      return scoreProjectRegions({
        rows: regionMetricRows,
        weights: weightMap,
        settings,
        metricRanges,
        metricValueLists,
        paletteProfile: scorePaletteProfile,
        metrics: activeMetricDefinitions,
      })
    },
    [activeMetricDefinitions, methodSettings, metricRanges, metricValueLists, regionMetricRows, scorePaletteProfile],
  )

  const unfilteredScoredRegions = useMemo<ScoredBoundaryRegion[]>(() => scoreRows(weights), [scoreRows, weights])

  // The stress tests and scenario trials read only each pass's order and scores, and run dozens of
  // passes for every weight change: `rankRegionScores` gives the same order and scores without
  // building whole regions or normalizing again. Other methods take the full pass.
  const rankRows = useCallback<RankRegions>(
    (weightMap, settings = methodSettings) =>
      rankForTrials({
        rows: regionMetricRows,
        weights: weightMap,
        settings,
        metricRanges,
        metricValueLists,
        paletteProfile: scorePaletteProfile,
        metrics: activeMetricDefinitions,
      }),
    [activeMetricDefinitions, methodSettings, metricRanges, metricValueLists, regionMetricRows, scorePaletteProfile],
  )

  // The reference recipe's scoring does not depend on the weights being edited.
  const referenceRegionScores = useMemo<ScoredBoundaryRegion[]>(
    () => (REFERENCE_PRESET ? scoreRows(REFERENCE_PRESET.weights) : []),
    [scoreRows],
  )

  // One set of perturbation trials for both the stress tests and the scenario comparison.
  const perturbationTrials = useMemo<TrialRegion[][]>(() => {
    if (!methodSettings.sensitivity || !unfilteredScoredRegions.length) return []
    return perturbedTrialWeights(weights, activeMetricDefinitions).map((trialWeights) => rankRows(trialWeights))
  }, [activeMetricDefinitions, methodSettings.sensitivity, rankRows, unfilteredScoredRegions.length, weights])

  const filterThresholds = useMemo(() => {
    const crimeValues = unfilteredScoredRegions
      .map((entry) => entry.metrics.crimePerCapita)
      .filter((value) => Number.isFinite(value) && value > 0)
    // Low-rated places score 0, so the median is taken over regions with any rated
    // restaurant rather than over non-zero values.
    const foodRiskValues = unfilteredScoredRegions
      .filter((entry) => entry.counts.restaurantRatedCount > 0)
      .map((entry) => entry.metrics.foodRiskScore)
      .filter((value) => Number.isFinite(value))
    return {
      crimePerCapita: crimeValues.length ? computeMedian(crimeValues) : Infinity,
      foodRiskScore: foodRiskValues.length ? computeMedian(foodRiskValues) : Infinity,
    }
  }, [unfilteredScoredRegions])

  const rankedRegions = useMemo<ScoredBoundaryRegion[]>(() => {
    const ranked = visibleRankings(unfilteredScoredRegions, scoreFilters.requireCoverage, (entry) => {
      if (scoreFilters.requirePopulation && entry.counts.populationSum <= 0) return false
      if (
        scoreFilters.requireParks &&
        entry.counts.parkCount + entry.counts.amenityCount <= 0 &&
        entry.counts.trailLengthKm <= 0
      ) {
        return false
      }
      if (scoreFilters.limitCrime && entry.metrics.crimePerCapita > filterThresholds.crimePerCapita) return false
      if (scoreFilters.limitFoodRisk && entry.metrics.foodRiskScore > filterThresholds.foodRiskScore) return false
      return true
    })
    return rankedWithAudit(ranked, referenceRegionScores)
  }, [filterThresholds, referenceRegionScores, scoreFilters, unfilteredScoredRegions])

  // Every ranked region is stress-tested, so the rank and score intervals in the panels
  // and exports are measured, not placeholders. The Robustness tab lists the top of them.
  const stressTests = useMemo(
    () =>
      stressTestRegions({
        rankedRegions,
        trials: perturbationTrials,
        weights,
        settings: methodSettings,
        metrics: activeMetricDefinitions,
        rank: rankRows,
      }),
    [activeMetricDefinitions, methodSettings, perturbationTrials, rankRows, rankedRegions, weights],
  )

  const scoredRegions = useMemo<ScoredBoundaryRegion[]>(() => {
    return rankedWithConfidence(rankedRegions, stressTests)
  }, [rankedRegions, stressTests])

  const robustnessResults = useMemo<RobustnessResult[]>(
    () =>
      stressTests.slice(0, ROBUSTNESS_LISTED_REGIONS).map(({ entry, ...test }) => ({
        ...test,
        regionId: entry.region.id,
        regionName: entry.region.name,
        baseRank: entry.rank,
        topDrivers: activeMetricDefinitions
          .filter((metric) => weights[metric.key] !== 0)
          .sort((a, b) => Math.abs(entry.contributions[b.key]) - Math.abs(entry.contributions[a.key]))
          .slice(0, 3)
          .map((metric) => metric.key),
      })),
    [activeMetricDefinitions, stressTests, weights],
  )

  const populationEquitySummary = useMemo<PopulationWeightedEquitySummary | null>(() => {
    const configuredDemographicMetric = methodSettings.healthyPlanPriority.demographicMetric
    const configuredEnvironmentMetric = methodSettings.healthyPlanPriority.environmentMetric
    const hasActiveConfiguredPair =
      methodSettings.aggregation === 'healthyPlanPairwisePriority' ||
      Boolean(
        configuredDemographicMetric &&
        configuredEnvironmentMetric &&
        weights[configuredDemographicMetric] !== 0 &&
        weights[configuredEnvironmentMetric] !== 0,
      )
    const demographicMetric =
      (hasActiveConfiguredPair ? configuredDemographicMetric : null) ||
      activeMetricDefinitions.find((metric) => metric.component === 'sensitivity' && weights[metric.key] !== 0)?.key ||
      null
    const environmentMetric =
      (hasActiveConfiguredPair ? configuredEnvironmentMetric : null) ||
      activeMetricDefinitions.find((metric) => metric.component === 'serviceAccess' && weights[metric.key] !== 0)
        ?.key ||
      null
    if (
      methodSettings.aggregation !== 'healthyPlanPairwisePriority' &&
      (!demographicMetric || !environmentMetric || weights[demographicMetric] === 0 || weights[environmentMetric] === 0)
    ) {
      return null
    }
    return computePopulationWeightedEquitySummary({
      regions: scoredRegions,
      metrics: activeMetricDefinitions,
      demographicMetric,
      environmentMetric,
    })
  }, [activeMetricDefinitions, methodSettings.aggregation, methodSettings.healthyPlanPriority, scoredRegions, weights])

  const filteredRegions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    if (!query) return scoredRegions
    return scoredRegions.filter(
      (entry) => entry.region.name.toLowerCase().includes(query) || entry.region.code.toLowerCase().includes(query),
    )
  }, [scoredRegions, searchQuery])

  const scoreSpread = useMemo(() => summarizeScores(scoredRegions), [scoredRegions])

  const selectedRegion = useMemo(() => {
    if (!selectedRegionId) return null
    return scoredRegions.find((entry) => entry.region.id === selectedRegionId) || null
  }, [scoredRegions, selectedRegionId])

  const selectedRegionDrivers = useMemo(
    () => (selectedRegion ? getScoreDrivers(selectedRegion, weights, 2) : []),
    [selectedRegion, weights],
  )

  const regionInsightRegion = useMemo(() => {
    if (!regionInsightRegionId) return null
    return scoredRegions.find((entry) => entry.region.id === regionInsightRegionId) || null
  }, [regionInsightRegionId, scoredRegions])

  const comparisonRegions = useMemo(() => {
    return comparisonIds
      .map((id) => scoredRegions.find((r) => r.region.id === id))
      .filter(Boolean) as ScoredBoundaryRegion[]
  }, [comparisonIds, scoredRegions])

  /** Thin regions still in the ranking — non-zero only when the coverage filter is off. */
  const thinCoverageCount = useMemo(
    () => scoredRegions.filter((region) => region.dataCoverageScore < MINIMUM_DATA_COVERAGE).length,
    [scoredRegions],
  )

  /** Thin regions the coverage filter is holding back, so the map can say so. */
  const lowCoverageExcludedCount = useMemo(() => {
    if (!scoreFilters.requireCoverage) return 0
    return unfilteredScoredRegions.filter((region) => region.dataCoverageScore < MINIMUM_DATA_COVERAGE).length
  }, [scoreFilters.requireCoverage, unfilteredScoredRegions])

  const scoreBands = useMemo(() => buildScoreBandSummary(scoredRegions), [scoredRegions])

  const componentSummaries = useMemo<ScoreComponentSummary[]>(() => {
    const referenceRegion = selectedRegion || scoredRegions[0]
    if (referenceRegion?.moduleScores?.length) {
      return referenceRegion.moduleScores.map((module) => ({
        key: 'deprivation',
        label: module.label,
        score: module.rank * 100,
        weightShare: referenceRegion.moduleScores?.length ? 1 / referenceRegion.moduleScores.length : 0,
        activeMetricCount: module.activeMetricCount,
      }))
    }
    const totalWeight = activeMetricDefinitions.reduce((sum, metric) => sum + Math.abs(weights[metric.key] ?? 0), 0)
    if (!referenceRegion || totalWeight <= 0) return []

    return Object.entries(METRIC_CATEGORY_LABELS)
      .map(([category, label]) => {
        const metrics = activeMetricDefinitions.filter(
          (metric) => metric.category === category && weights[metric.key] !== 0,
        )
        const categoryWeight = metrics.reduce((sum, metric) => sum + Math.abs(weights[metric.key] ?? 0), 0)
        const categoryContribution = metrics.reduce(
          (sum, metric) => sum + (referenceRegion.contributions[metric.key] ?? 0),
          0,
        )
        return {
          key: category as ScoreComponentSummary['key'],
          label,
          score: categoryWeight > 0 ? clampScore((categoryContribution / (categoryWeight / totalWeight)) * 100) : 0,
          weightShare: categoryWeight / totalWeight,
          activeMetricCount: metrics.length,
        }
      })
      .filter((summary) => summary.activeMetricCount > 0)
  }, [activeMetricDefinitions, scoredRegions, selectedRegion, weights])

  const scenarioComparison = useMemo<ScenarioComparison | null>(() => {
    if (!REFERENCE_PRESET || !unfilteredScoredRegions.length) return null
    return scenarioComparisonOf({
      label: REFERENCE_PRESET.label,
      referenceRegionScores,
      scoredRegions,
      trials: perturbationTrials,
      sensitivity: methodSettings.sensitivity,
    })
  }, [
    methodSettings.sensitivity,
    perturbationTrials,
    referenceRegionScores,
    scoredRegions,
    unfilteredScoredRegions.length,
  ])

  const densitySummary = useMemo(() => {
    const values = scoredRegions.map((entry) => entry.metrics[densityMetric]).filter((value) => Number.isFinite(value))
    if (!values.length) return null
    const sum = values.reduce((total, value) => total + value, 0)
    return {
      min: Math.min(...values),
      max: Math.max(...values),
      median: computeMedian(values),
      average: sum / values.length,
    }
  }, [densityMetric, scoredRegions])

  const densityLeaders = useMemo(() => {
    return scoredRegions
      .filter((entry) => Number.isFinite(entry.metrics[densityMetric]))
      .sort((a, b) => b.metrics[densityMetric] - a.metrics[densityMetric])
  }, [densityMetric, scoredRegions])

  const equationPreview = useMemo(
    () => scoreEquation(activeMetricDefinitions, methodSettings, weights),
    [activeMetricDefinitions, methodSettings, weights],
  )

  return {
    activePresetKey,
    activePreset,
    resolvedExampleKey,
    activeExample,
    scorePaletteProfile,
    scoreRows,
    unfilteredScoredRegions,
    scoredRegions,
    filteredRegions,
    scoreSpread,
    selectedRegion,
    selectedRegionDrivers,
    regionInsightRegion,
    comparisonRegions,
    thinCoverageCount,
    lowCoverageExcludedCount,
    scoreBands,
    componentSummaries,
    populationEquitySummary,
    robustnessResults,
    scenarioComparison,
    densitySummary,
    densityLeaders,
    equationPreview,
  }
}

export type ScoreBuilderResults = ReturnType<typeof useScoreBuilderResults>
