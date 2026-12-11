import { rankStability, summarizeScores } from './scoreSummaries'
import { computeMedian } from './spatial'
import type {
  RobustnessResult,
  ScenarioComparison,
  ScoredBoundaryRegion,
  ScoreMetricDefinition,
  ScoreMethodSettings,
  ScoreMetricWeightMap,
} from '../types'

/** How many weight perturbations the stress tests and the scenario comparison try. */
export const PERTURBATION_TRIALS = 24

/** What a trial pass gives back, in index order: the region and its score. */
export interface TrialRegion {
  region: { id: string; name: string }
  score: number
}

/** One scoring pass of the current regions under other weights or another method, in index order. */
export type RankRegions = (weights: ScoreMetricWeightMap, settings?: ScoreMethodSettings) => TrialRegion[]

export interface RegionStressTest {
  entry: ScoredBoundaryRegion
  medianRank: number
  rankInterval: [number, number]
  scoreInterval: [number, number]
  stability: RobustnessResult['stability']
}

/**
 * The weights each perturbation trial scores with: every non-zero weight moved by up to 15%
 * along a fixed wave, so the same weights always give the same trials. The stress tests and
 * the scenario comparison read the same trials.
 */
export function perturbedTrialWeights(
  weights: ScoreMetricWeightMap,
  metrics: ScoreMetricDefinition[],
): ScoreMetricWeightMap[] {
  return Array.from({ length: PERTURBATION_TRIALS }, (_, trial) => {
    const perturbedWeights = { ...weights }
    metrics.forEach((metric, index) => {
      const weight = weights[metric.key]
      if (weight === 0) return
      const wave = Math.sin((trial + 1) * (index + 3) * 1.618)
      perturbedWeights[metric.key] = Math.round(weight * (1 + wave * 0.15))
    })
    return perturbedWeights
  })
}

/**
 * Every ranked region's rank and score across the perturbation trials, each active metric
 * dropped in turn, and the other normalizations, so the rank and score intervals in the panels
 * and exports are measured, not placeholders.
 */
export function stressTestRegions({
  rankedRegions,
  trials,
  weights,
  settings,
  metrics,
  rank,
}: {
  rankedRegions: ScoredBoundaryRegion[]
  /** The passes under `perturbedTrialWeights`, in order. */
  trials: TrialRegion[][]
  weights: ScoreMetricWeightMap
  settings: ScoreMethodSettings
  metrics: ScoreMetricDefinition[]
  rank: RankRegions
}): RegionStressTest[] {
  if (!settings.sensitivity || !rankedRegions.length) return []
  const eligibleIds = new Set(rankedRegions.map((entry) => entry.region.id))
  const rankSamples = new Map<string, number[]>()
  const scoreSamples = new Map<string, number[]>()
  rankedRegions.forEach((entry) => {
    rankSamples.set(entry.region.id, [entry.rank])
    scoreSamples.set(entry.region.id, [entry.score])
  })

  const sampleRows = (rows: TrialRegion[]) => {
    rows
      .filter((entry) => eligibleIds.has(entry.region.id))
      .forEach((entry, index) => {
        rankSamples.get(entry.region.id)?.push(index + 1)
        scoreSamples.get(entry.region.id)?.push(entry.score)
      })
  }

  trials.forEach(sampleRows)
  metrics
    .filter((metric) => weights[metric.key] !== 0)
    .forEach((metric) => {
      sampleRows(rank({ ...weights, [metric.key]: 0 }))
    })
  ;(['minMax', 'winsorizedMinMax', 'percentile', 'zScore'] as const).forEach((normalization) => {
    if (normalization === settings.normalization) return
    sampleRows(rank(weights, { ...settings, normalization }))
  })

  return rankedRegions.map((entry) => {
    const ranks = [...(rankSamples.get(entry.region.id) || [entry.rank])].sort((a, b) => a - b)
    const scores = [...(scoreSamples.get(entry.region.id) || [entry.score])].sort((a, b) => a - b)
    return {
      entry,
      medianRank: computeMedian(ranks),
      rankInterval: [ranks[0], ranks[ranks.length - 1]],
      scoreInterval: [scores[0], scores[scores.length - 1]],
      stability: rankStability(ranks[ranks.length - 1] - ranks[0], rankedRegions.length),
    }
  })
}

/** The current index set against a reference recipe, and how steady its top is across the trials. */
export function scenarioComparisonOf({
  label,
  referenceRegionScores,
  scoredRegions,
  trials,
  sensitivity,
}: {
  label: string
  /** The reference recipe's own scoring of every region, in its index order. */
  referenceRegionScores: ScoredBoundaryRegion[]
  scoredRegions: ScoredBoundaryRegion[]
  /** The passes under `perturbedTrialWeights`, in order. */
  trials: TrialRegion[][]
  sensitivity: boolean
}): ScenarioComparison {
  const eligibleIds = new Set(scoredRegions.map((entry) => entry.region.id))
  const referenceEligible = referenceRegionScores
    .filter((entry) => eligibleIds.has(entry.region.id))
    .map((entry, index) => ({ ...entry, rank: index + 1 }))
  const scoreSpread = summarizeScores(scoredRegions)
  const referenceSpread = summarizeScores(referenceEligible)
  const referenceById = new Map(referenceEligible.map((entry) => [entry.region.id, entry]))
  const changedMost = scoredRegions
    .map((entry) => ({
      regionId: entry.region.id,
      regionName: entry.region.name,
      delta: entry.score - (referenceById.get(entry.region.id)?.score ?? entry.score),
    }))
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 5)
  const referenceTopIds = new Set(
    referenceEligible.slice(0, Math.max(1, Math.ceil(referenceEligible.length * 0.15))).map((entry) => entry.region.id),
  )
  const alwaysHighPriority = scoredRegions
    .filter(
      (entry) =>
        entry.rank <= Math.max(1, Math.ceil(scoredRegions.length * 0.15)) && referenceTopIds.has(entry.region.id),
    )
    .slice(0, 5)
    .map((entry) => ({ regionId: entry.region.id, regionName: entry.region.name }))
  const currentTopId = scoredRegions[0]?.region.id || null
  const trialCount = sensitivity && currentTopId ? trials.length : 0
  let stableTopCount = 0
  let averageRankShift = 0
  const trialRankShiftById = new Map<string, number>()

  if (trialCount > 0) {
    const baseRankById = new Map(scoredRegions.map((entry) => [entry.region.id, entry.rank]))
    for (const trial of trials) {
      const trialRows = trial.filter((entry) => eligibleIds.has(entry.region.id))
      if ((trialRows[0]?.region.id || null) === currentTopId) stableTopCount += 1
      const rankShift =
        trialRows.reduce((sum, entry, index) => {
          const baseRank = baseRankById.get(entry.region.id)
          if (!baseRank) return sum
          const shift = Math.abs(baseRank - (index + 1))
          trialRankShiftById.set(entry.region.id, (trialRankShiftById.get(entry.region.id) || 0) + shift)
          return sum + shift
        }, 0) / Math.max(1, trialRows.length)
      averageRankShift += rankShift
    }
    averageRankShift /= trialCount
  }
  const sensitiveRegions = Array.from(trialRankShiftById.entries())
    .map(([regionId, rankShift]) => ({
      regionId,
      regionName: scoredRegions.find((entry) => entry.region.id === regionId)?.region.name || regionId,
      rankShift: trialCount > 0 ? rankShift / trialCount : 0,
    }))
    .sort((a, b) => b.rankShift - a.rankShift)
    .slice(0, 5)

  return {
    label,
    currentTopName: scoredRegions[0]?.region.name || null,
    currentTopScore: scoredRegions[0]?.score || 0,
    referenceTopName: referenceEligible[0]?.region.name || null,
    referenceTopScore: referenceEligible[0]?.score || 0,
    averageDelta: scoreSpread.average - referenceSpread.average,
    topChanged: (scoredRegions[0]?.region.id || null) !== (referenceEligible[0]?.region.id || null),
    stableTopShare: trialCount > 0 ? stableTopCount / trialCount : 1,
    averageRankShift,
    changedMost,
    alwaysHighPriority,
    sensitiveRegions,
  }
}
