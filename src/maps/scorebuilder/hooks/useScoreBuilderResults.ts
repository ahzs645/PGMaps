import { useCallback, useMemo } from 'react'
import type { RegionLevel } from '@/maps/airquality'
import { SCORE_BUILDER_EXAMPLES, SCORE_PALETTE_PROFILES, SCORE_PRESETS, getScorePaletteProfile } from '../constants'
import { scoreRegionRowsWithHealthyPlanPriority } from '../lib/healthyPlanPriorityScoring'
import { scoreRegionRowsWithModulePercentiles } from '../lib/modulePercentileScoring'
import { scoreRegionRowsWithBcEnviroScreen } from '../lib/bcEnviroScreenScoring'
import { computePopulationWeightedEquitySummary, type PopulationWeightedEquitySummary } from '../lib/populationSummary'
import { getActivePresetKey, scoreDataSourcesEqual, scoreWeightsEqual } from '../lib/presets'
import { getScoreDrivers } from '../lib/scoreDrivers'
import {
  clampScore,
  rankRegionScores,
  scoreRegionRows,
  type MetricValueListMap,
  type RegionMetricRow,
} from '../lib/scoring'
import { buildScoreBandSummary, summarizeScores } from '../lib/scoreSummaries'
import {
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
import { equationTermEffect } from '../lib/termEffect'

/** The Robustness tab lists this many regions; every ranked region is still tested. */
const ROBUSTNESS_LISTED_REGIONS = 12

const RANK_CONFIDENCE_BY_STABILITY: Record<RobustnessResult['stability'], ScoredBoundaryRegion['rankConfidence']> = {
  stable: 'Stable priority',
  moderate: 'Borderline priority',
  sensitive: 'Sensitive result',
}

/** The recipe every index is compared with in the equity audit and the scenario comparison. */
const REFERENCE_PRESET = SCORE_PRESETS.find((preset) => preset.key === 'balancedCoverage') || SCORE_PRESETS[0]

/** Methods `scoreRegionRows` scores, which `rankRegionScores` can rank without building whole regions. */
const RANKABLE_AGGREGATIONS = new Set(['additive', 'geometric', 'accessThreshold', 'cumulativeBurden'])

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
      if (settings.aggregation === 'healthyPlanPairwisePriority') {
        return scoreRegionRowsWithHealthyPlanPriority({
          rows: regionMetricRows,
          weights: weightMap,
          settings,
          metricRanges,
          metricValueLists,
          paletteProfile: scorePaletteProfile,
          demographicMetricKey: settings.healthyPlanPriority.demographicMetric,
          environmentMetricKey: settings.healthyPlanPriority.environmentMetric,
        })
      }
      if (settings.aggregation === 'modulePercentileRankedSum') {
        return scoreRegionRowsWithModulePercentiles({
          rows: regionMetricRows,
          weights: weightMap,
          settings,
          metricRanges,
          metricValueLists,
          paletteProfile: scorePaletteProfile,
        })
      }
      if (settings.aggregation === 'bcEnviroScreenProduct') {
        return scoreRegionRowsWithBcEnviroScreen({
          rows: regionMetricRows,
          weights: weightMap,
          settings,
          paletteProfile: scorePaletteProfile,
        })
      }
      return scoreRegionRows({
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
      RANKABLE_AGGREGATIONS.has(settings.aggregation)
        ? rankRegionScores({
            rows: regionMetricRows,
            weights: weightMap,
            settings,
            metricRanges,
            metricValueLists,
            metrics: activeMetricDefinitions,
          })
        : scoreRows(weightMap, settings),
    [activeMetricDefinitions, methodSettings, metricRanges, metricValueLists, regionMetricRows, scoreRows],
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
    const filtered = unfilteredScoredRegions.filter((entry) => {
      // Coverage first: a region scored almost entirely from zero-filled metrics is
      // not a low-scoring region, it is an unmeasured one.
      if (scoreFilters.requireCoverage && entry.dataCoverageScore < MINIMUM_DATA_COVERAGE) return false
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
    const ranked = filtered.map((row, index) => ({
      ...row,
      rank: index + 1,
      rankInterval: [index + 1, index + 1] as [number, number],
    }))
    const referenceById = new Map(
      referenceRegionScores.map((entry, index) => [entry.region.id, { ...entry, rank: index + 1 }]),
    )
    return ranked.map((row) => {
      const reference = referenceById.get(row.region.id)
      const nearestBandBoundary = [40, 55, 70].reduce(
        (nearest, boundary) => Math.min(nearest, Math.abs(row.score - boundary)),
        Infinity,
      )
      const deprivationQuintile =
        row.metrics.cimdComposite > 0 ? Math.max(1, Math.min(5, Math.ceil(row.metrics.cimdComposite * 5))) : null
      const burdenOverlap = Math.sqrt(
        Math.max(
          row.normalizedMetrics.foodRiskScore,
          row.normalizedMetrics.crimePerCapita,
          row.normalizedMetrics.shadeGap,
        ) * Math.max(row.normalizedMetrics.cimdComposite, row.normalizedMetrics.populationDensity),
      )
      return {
        ...row,
        rankConfidence:
          row.dataCoverageScore < 0.6 || nearestBandBoundary <= 2 ? 'Borderline priority' : 'Sensitive result',
        equityAudit: {
          referenceRank: reference?.rank ?? null,
          rankDelta: reference ? reference.rank - row.rank : 0,
          referenceScore: reference?.score ?? null,
          deprivationQuintile,
          burdenOverlap: Number.isFinite(burdenOverlap) ? burdenOverlap : 0,
          cutoffWarning:
            nearestBandBoundary <= 2
              ? 'Near score-band cutoff; review rank confidence before using as a threshold.'
              : null,
        },
      }
    })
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
    if (!stressTests.length) return rankedRegions.map((entry) => ({ ...entry, rankConfidence: 'Not tested' as const }))
    return stressTests.map(({ entry, rankInterval, scoreInterval, stability }) => ({
      ...entry,
      rankInterval,
      scoreInterval,
      // Thin data or a score beside a band cutoff stays a caution however steady the rank.
      rankConfidence:
        entry.rankConfidence === 'Borderline priority' ? entry.rankConfidence : RANK_CONFIDENCE_BY_STABILITY[stability],
    }))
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

  const equationPreview = useMemo(() => {
    if (methodSettings.aggregation === 'healthyPlanPairwisePriority') {
      const demographicMetric = activeMetricDefinitions.find(
        (metric) => metric.key === methodSettings.healthyPlanPriority.demographicMetric,
      )
      const environmentMetric = activeMetricDefinitions.find(
        (metric) => metric.key === methodSettings.healthyPlanPriority.environmentMetric,
      )
      return `priority_score = ${demographicMetric?.shortLabel ?? 'vulnerability'} decile - ${environmentMetric?.shortLabel ?? 'environment'} decile where vulnerability decile > 5 and environment benefit decile < 6`
    }
    const activeTerms = activeMetricDefinitions.filter((metric) => weights[metric.key] !== 0)
    if (!activeTerms.length) return 'No active terms. Move any weight above or below zero.'
    if (methodSettings.aggregation === 'modulePercentileRankedSum') {
      const moduleNames = Array.from(new Set(activeTerms.map((metric) => metric.indexModule || 'localContext')))
      return `score = percentile_rank(sum(module ranks: ${moduleNames.join(' + ')}))`
    }
    if (methodSettings.aggregation === 'bcEnviroScreenProduct') {
      return methodSettings.bcEnviroScreenFormula.mode === 'custom'
        ? `score = clamp(${methodSettings.bcEnviroScreenFormula.expression}, 0, 100)`
        : 'score = max-scaled landscape burden × max-scaled population characteristics'
    }
    if (methodSettings.aggregation === 'accessThreshold') {
      return `score = access hits >= ${(methodSettings.accessThreshold.minimumAccess * 100).toFixed(0)}%, target ${methodSettings.accessThreshold.minimumHits}`
    }
    if (methodSettings.aggregation === 'cumulativeBurden') {
      const groups = { burden: [] as string[], vulnerability: [] as string[], 'adaptive gap': [] as string[] }
      const left: string[] = []
      for (const metric of activeTerms) {
        const effect = equationTermEffect('cumulativeBurden', metric, weights[metric.key])
        if (!effect.counted) {
          left.push(metric.shortLabel)
          continue
        }
        const term = `${Math.abs(weights[metric.key])}×${effect.raises === -1 ? 'low ' : ''}${metric.shortLabel}`
        if (metric.component === 'sensitivity') groups.vulnerability.push(term)
        else if (metric.component === 'adaptiveCapacity' || metric.component === 'serviceAccess')
          groups['adaptive gap'].push(term)
        else groups.burden.push(term)
      }
      const parts = Object.entries(groups).map(
        ([name, terms]) => `${name} = weighted average(${terms.length ? terms.join(' + ') : 'none'})`,
      )
      return `score = √(burden × max(vulnerability, adaptive gap)); ${parts.join('; ')}${
        left.length ? `; not used: ${left.join(', ')}` : ''
      }; each metric's own direction applies, not its sign`
    }
    if (methodSettings.aggregation === 'geometric') {
      const total = activeTerms.reduce((sum, metric) => sum + Math.abs(weights[metric.key]), 0)
      const factors = activeTerms.map((metric) => {
        const weight = weights[metric.key]
        const exponent = total > 0 ? (Math.abs(weight) / total).toFixed(2) : '0'
        return weight < 0 ? `(1 − ${metric.shortLabel})^${exponent}` : `${metric.shortLabel}^${exponent}`
      })
      return `score = weighted geometric mean(${factors.join(' × ')})`
    }
    const terms = activeTerms.map((metric) => {
      const weight = weights[metric.key]
      return weight < 0 ? `${Math.abs(weight)}×low ${metric.shortLabel}` : `${weight}×${metric.shortLabel}`
    })
    return `score = weighted average(${terms.join(' + ')})`
  }, [
    activeMetricDefinitions,
    methodSettings.aggregation,
    methodSettings.accessThreshold,
    methodSettings.bcEnviroScreenFormula,
    methodSettings.healthyPlanPriority,
    weights,
  ])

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
