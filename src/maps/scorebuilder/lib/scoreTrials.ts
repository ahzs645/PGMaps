import { computeMedian, rankStability, summarizeScores } from './scoreSummaries'
import { rankRegionScores } from './scoring'
import { scoreProjectRegions } from './scoreProjectRegions'
import { SCORE_PRESETS } from '../constants/presets'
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
/** The recipe every index is compared with in the equity audit and the scenario comparison. */
export const REFERENCE_PRESET = SCORE_PRESETS.find((preset) => preset.key === 'balancedCoverage') || SCORE_PRESETS[0]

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
 * the scenario comparison read the same trials. The moved weights stay fractional: rounded to
 * whole points, a weight of 3 or less never moved, and an index of small weights read as steady
 * without having been tested.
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
      perturbedWeights[metric.key] = weight * (1 + wave * 0.15)
    })
    return perturbedWeights
  })
}

/**
 * Every ranked region's rank and score across the perturbation trials, each active metric
 * dropped in turn, and the other normalizations, so the rank and score intervals in the panels
 * and exports are measured, not placeholders.
 */
export function* stressTestSteps({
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
}): Generator<void, RegionStressTest[]> {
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
  for (const metric of metrics) {
    if (weights[metric.key] === 0) continue
    sampleRows(rank({ ...weights, [metric.key]: 0 }))
    yield
  }
  for (const normalization of ['minMax', 'winsorizedMinMax', 'percentile', 'zScore'] as const) {
    if (normalization === settings.normalization) continue
    sampleRows(rank(weights, { ...settings, normalization }))
    yield
  }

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

// The browser runs synchronously. Field yields between passes and can cancel a superseded run.
export function stressTestRegions(input: Parameters<typeof stressTestSteps>[0]): RegionStressTest[] {
  const steps = stressTestSteps(input)
  let step = steps.next()
  while (!step.done) step = steps.next()
  return step.value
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
  const names = new Map(scoredRegions.map(({ region }) => [region.id, region.name]))
  const sensitiveRegions = Array.from(trialRankShiftById.entries())
    .map(([regionId, rankShift]) => ({
      regionId,
      regionName: names.get(regionId) || regionId,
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
    stableTopShare: trialCount > 0 ? stableTopCount / trialCount : null,
    averageRankShift: trialCount > 0 ? averageRankShift : null,
    changedMost,
    alwaysHighPriority,
    sensitiveRegions,
  }
}

/** Methods `scoreRegionRows` scores, which `rankRegionScores` can rank without building whole regions. */
const RANKABLE_AGGREGATIONS = new Set([
  'additive',
  'geometric',
  'accessThreshold',
  'cumulativeBurden',
  'climateHealthCategories',
])

export function rankForTrials(input: Parameters<typeof scoreProjectRegions>[0]): TrialRegion[] {
  return RANKABLE_AGGREGATIONS.has(input.settings.aggregation) ? rankRegionScores(input) : scoreProjectRegions(input)
}

export function rankedWithAudit(
  ranked: ScoredBoundaryRegion[],
  referenceRegionScores: ScoredBoundaryRegion[],
): ScoredBoundaryRegion[] {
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
}

const RANK_CONFIDENCE_BY_STABILITY: Record<RobustnessResult['stability'], ScoredBoundaryRegion['rankConfidence']> = {
  stable: 'Stable priority',
  moderate: 'Borderline priority',
  sensitive: 'Sensitive result',
}

export function rankedWithConfidence(
  rankedRegions: ScoredBoundaryRegion[],
  stressTests: RegionStressTest[],
): ScoredBoundaryRegion[] {
  if (!stressTests.length) return rankedRegions.map((entry) => ({ ...entry, rankConfidence: 'Not tested' as const }))
  return stressTests.map(({ entry, rankInterval, scoreInterval, stability }) => ({
    ...entry,
    rankInterval,
    scoreInterval,
    // Thin data or a score beside a band cutoff stays a caution however steady the rank.
    rankConfidence:
      entry.rankConfidence === 'Borderline priority' ? entry.rankConfidence : RANK_CONFIDENCE_BY_STABILITY[stability],
  }))
}
