import { describe, expect, it } from 'vitest'
import { SCORE_METRICS, SCORE_PALETTE_PROFILES, SCORE_PRESETS, ZERO_WEIGHTS } from '../constants'
import { CLIMATE_HEALTH_EXAMPLES } from '../constants/climateHealthExamples'
import { CLIMATE_HEALTH_METRICS } from '../constants/climateHealthMetrics'
import { createInitialScoreBuilderState } from '../hooks/scoreBuilderReducer'
import type {
  ScoredBoundaryRegion,
  ScoreMethodSettings,
  ScoreMetricDefinition,
  ScoreMetricWeightMap,
  RegionDataCounts,
} from '../types'
import { rankStability, summarizeScores } from './scoreSummaries'
import { perturbedTrialWeights, scenarioComparisonOf, stressTestRegions, type TrialRegion } from './scoreTrials'
import {
  buildMetricRanges,
  buildMetricValueLists,
  rankRegionScores,
  scoreRegionRows,
  type RegionMetricRow,
} from './scoring'
import { computeMedian } from './spatial'

/** A seeded generator, so a failure names the same study area every run. */
function seeded(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

const METRICS = SCORE_METRICS as ScoreMetricDefinition[]
// Enough regions for ties and gaps in every metric. The page froze on 2401, but these tests compare results, not speed.
const REGION_COUNT = 601

/**
 * A study area with what real ones have: ties, zero-heavy
 * metrics, missing values, regions some sources do not reach, and names that tie on score.
 */
function studyArea(): RegionMetricRow[] {
  const random = seeded(2401)
  const shapes = METRICS.map(() => Math.floor(random() * 4))
  return Array.from({ length: REGION_COUNT }, (_, index) => {
    const covered = new Map<string, number>()
    const counts = new Proxy({} as RegionDataCounts, {
      get(_, key: string) {
        if (!covered.has(key)) covered.set(key, random() < 0.8 ? 1 + Math.floor(random() * 20) : 0)
        return covered.get(key)
      },
    })
    const metrics = Object.fromEntries(
      METRICS.map((metric, column) => {
        const draw = random()
        const shape = shapes[column]
        const value =
          shape === 0
            ? Math.round(draw * 10) // few distinct values: ties everywhere
            : shape === 1
              ? draw < 0.6
                ? 0
                : draw * 1000 // mostly zero
              : shape === 2
                ? draw < 0.05
                  ? Number.NaN
                  : draw ** 3 * 50 // skewed, with gaps
                : draw * 100
        return [metric.key, value]
      }),
    )
    return {
      region: {
        id: `w${index}`,
        name: `Watershed ${index % 251}`,
        source: 'watershed',
        level: 'assessmentWatershed',
        code: `${index}`,
        areaKm2: 1,
      },
      metrics,
      counts,
    } as unknown as RegionMetricRow
  })
}

const rows = studyArea()
const metricRanges = buildMetricRanges(rows, METRICS)
const metricValueLists = buildMetricValueLists(rows, METRICS)
const baseSettings = createInitialScoreBuilderState(new URLSearchParams()).methodSettings
const paletteProfile =
  SCORE_PALETTE_PROFILES[Object.keys(SCORE_PALETTE_PROFILES)[0] as keyof typeof SCORE_PALETTE_PROFILES]

const random = seeded(7)
const mixedWeights = Object.fromEntries(
  METRICS.map((metric) => [metric.key, random() < 0.85 ? 0 : Math.round((random() - 0.35) * 60)]),
) as ScoreMetricWeightMap

const plainPasses = new Map<string, ScoredBoundaryRegion[]>()
/** The full pass, run once for each set of weights and settings: the stress tests and the scenario share theirs. */
const plain = (weights: ScoreMetricWeightMap, settings: ScoreMethodSettings) => {
  const key = JSON.stringify([weights, settings])
  let pass = plainPasses.get(key)
  if (!pass) {
    pass = scoreRegionRows({
      rows,
      weights,
      settings,
      metricRanges,
      metricValueLists,
      paletteProfile,
      metrics: METRICS,
    })
    plainPasses.set(key, pass)
  }
  return pass
}
const fast = (weights: ScoreMetricWeightMap, settings: ScoreMethodSettings) =>
  rankRegionScores({ rows, weights, settings, metricRanges, metricValueLists, metrics: METRICS })
const order = (regions: TrialRegion[]) => regions.map((entry) => [entry.region.id, entry.score])

// The plain side scores every region in full on every pass: that slowness is what is being replaced.
const FULL_PASS_TIMEOUT_MS = 180_000

describe('rankRegionScores', () => {
  it(
    'gives the full pass’s order and scores to the digit for every method',
    () => {
      for (const aggregation of ['additive', 'geometric', 'accessThreshold', 'cumulativeBurden'] as const) {
        for (const normalization of ['minMax', 'winsorizedMinMax', 'percentile', 'zScore'] as const) {
          for (const missingData of ['zero', 'neutral'] as const) {
            const settings = { ...baseSettings, aggregation, normalization, missingData }
            for (const weights of [mixedWeights, SCORE_PRESETS[0].weights]) {
              expect(order(fast(weights, settings)), `${aggregation} ${normalization} ${missingData}`).toEqual(
                order(plain(weights, settings)),
              )
            }
          }
        }
      }
    },
    FULL_PASS_TIMEOUT_MS,
  )

  it(
    'gives the full pass’s order and scores for the climate-health index',
    () => {
      const climateMetrics = [...METRICS, ...CLIMATE_HEALTH_METRICS]
      const draw = seeded(11)
      const climateRows = rows.map((row) => ({
        ...row,
        metrics: {
          ...row.metrics,
          ...Object.fromEntries(
            CLIMATE_HEALTH_METRICS.map((metric) => [metric.key, draw() < 0.03 ? Number.NaN : draw() * 40]),
          ),
        },
      })) as RegionMetricRow[]
      const ranges = buildMetricRanges(climateRows, climateMetrics)
      const lists = buildMetricValueLists(climateRows, climateMetrics)
      const input = { rows: climateRows, metricRanges: ranges, metricValueLists: lists, metrics: climateMetrics }
      for (const example of CLIMATE_HEALTH_EXAMPLES.slice(0, 4)) {
        for (const normalization of ['minMax', 'zScore'] as const) {
          for (const missingData of ['zero', 'neutral'] as const) {
            const settings = {
              ...baseSettings,
              ...example.methodSettings,
              normalization,
              missingData,
            } as ScoreMethodSettings
            expect(settings.aggregation).toBe('climateHealthCategories')
            expect(
              order(rankRegionScores({ ...input, weights: example.weights, settings })),
              `${example.key} ${normalization} ${missingData}`,
            ).toEqual(order(scoreRegionRows({ ...input, weights: example.weights, settings, paletteProfile })))
          }
        }
      }
    },
    FULL_PASS_TIMEOUT_MS,
  )

  it('agrees when every weight is zero', () => {
    const zero = Object.fromEntries(METRICS.map((metric) => [metric.key, 0])) as ScoreMetricWeightMap
    expect(order(fast(zero, baseSettings))).toEqual(order(plain(zero, baseSettings)))
  })
})

/**
 * The hook's stress tests and scenario comparison as they were before the trials were shared
 * and ranked without whole regions: every pass a full `scoreRegionRows`.
 */
function plainStressTests(
  rankedRegions: ScoredBoundaryRegion[],
  weights: ScoreMetricWeightMap,
  settings: ScoreMethodSettings,
) {
  const scoreRows = (weightMap: ScoreMetricWeightMap, method = settings) => plain(weightMap, method)
  const eligibleIds = new Set(rankedRegions.map((entry) => entry.region.id))
  const rankSamples = new Map<string, number[]>()
  const scoreSamples = new Map<string, number[]>()
  rankedRegions.forEach((entry) => {
    rankSamples.set(entry.region.id, [entry.rank])
    scoreSamples.set(entry.region.id, [entry.score])
  })
  const sampleRows = (regions: ScoredBoundaryRegion[]) => {
    regions
      .filter((entry) => eligibleIds.has(entry.region.id))
      .forEach((entry, index) => {
        rankSamples.get(entry.region.id)?.push(index + 1)
        scoreSamples.get(entry.region.id)?.push(entry.score)
      })
  }
  for (let trial = 0; trial < 24; trial += 1) {
    const perturbedWeights = { ...weights }
    METRICS.forEach((metric, index) => {
      const weight = weights[metric.key]
      if (weight === 0) return
      const wave = Math.sin((trial + 1) * (index + 3) * 1.618)
      perturbedWeights[metric.key] = weight * (1 + wave * 0.15)
    })
    sampleRows(scoreRows(perturbedWeights))
  }
  METRICS.filter((metric) => weights[metric.key] !== 0).forEach((metric) => {
    sampleRows(scoreRows({ ...weights, [metric.key]: 0 }))
  })
  ;(['minMax', 'winsorizedMinMax', 'percentile', 'zScore'] as const).forEach((normalization) => {
    if (normalization === settings.normalization) return
    sampleRows(scoreRows(weights, { ...settings, normalization }))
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

function plainScenario(
  scoredRegions: ScoredBoundaryRegion[],
  weights: ScoreMetricWeightMap,
  settings: ScoreMethodSettings,
) {
  const referenceEligible = plain(SCORE_PRESETS[0].weights, settings)
    .filter((entry) => scoredRegions.some((region) => region.region.id === entry.region.id))
    .map((entry, index) => ({ ...entry, rank: index + 1 }))
  const currentTopId = scoredRegions[0]?.region.id || null
  const eligibleIds = new Set(scoredRegions.map((entry) => entry.region.id))
  const baseRankById = new Map(scoredRegions.map((entry) => [entry.region.id, entry.rank]))
  let stableTopCount = 0
  let averageRankShift = 0
  const trialRankShiftById = new Map<string, number>()
  for (let trial = 0; trial < 24; trial += 1) {
    const perturbedWeights = { ...weights }
    METRICS.forEach((metric, index) => {
      const weight = weights[metric.key]
      if (weight === 0) return
      const wave = Math.sin((trial + 1) * (index + 3) * 1.618)
      perturbedWeights[metric.key] = weight * (1 + wave * 0.15)
    })
    const trialRows = plain(perturbedWeights, settings).filter((entry) => eligibleIds.has(entry.region.id))
    if ((trialRows[0]?.region.id || null) === currentTopId) stableTopCount += 1
    averageRankShift +=
      trialRows.reduce((sum, entry, index) => {
        const baseRank = baseRankById.get(entry.region.id)
        if (!baseRank) return sum
        const shift = Math.abs(baseRank - (index + 1))
        trialRankShiftById.set(entry.region.id, (trialRankShiftById.get(entry.region.id) || 0) + shift)
        return sum + shift
      }, 0) / Math.max(1, trialRows.length)
  }
  return {
    referenceTop: referenceEligible[0]?.region.id,
    averageDelta: summarizeScores(scoredRegions).average - summarizeScores(referenceEligible).average,
    stableTopShare: stableTopCount / 24,
    averageRankShift: averageRankShift / 24,
    sensitiveRegions: Array.from(trialRankShiftById.entries())
      .map(([regionId, rankShift]) => ({ regionId, rankShift: rankShift / 24 }))
      .sort((a, b) => b.rankShift - a.rankShift)
      .slice(0, 5),
  }
}

describe('stress tests and scenario comparison', () => {
  it(
    'measure the same intervals, stability and scenario as scoring every pass in full',
    () => {
      for (const normalization of ['minMax', 'percentile'] as const) {
        const settings = { ...baseSettings, aggregation: 'additive' as const, normalization, sensitivity: true }
        const weights = mixedWeights
        // Rank every other region, as a filter would.
        const scoredRegions = plain(weights, settings)
          .filter((_, index) => index % 2 === 0)
          .map((entry, index) => ({ ...entry, rank: index + 1 }))
        const trials = perturbedTrialWeights(weights, METRICS).map((trialWeights) => fast(trialWeights, settings))
        const measured = stressTestRegions({
          rankedRegions: scoredRegions,
          trials,
          weights,
          settings,
          metrics: METRICS,
          rank: (weightMap, method = settings) => fast(weightMap, method),
        })
        expect(measured).toEqual(plainStressTests(scoredRegions, weights, settings))

        const scenario = scenarioComparisonOf({
          label: SCORE_PRESETS[0].label,
          referenceRegionScores: plain(SCORE_PRESETS[0].weights, settings),
          scoredRegions,
          trials,
          sensitivity: true,
        })
        const expected = plainScenario(scoredRegions, weights, settings)
        expect(scenario.referenceTopName).toBe(
          scoredRegions.length ? `Watershed ${Number(expected.referenceTop!.slice(1)) % 251}` : null,
        )
        expect(scenario.averageDelta).toBe(expected.averageDelta)
        expect(scenario.stableTopShare).toBe(expected.stableTopShare)
        expect(scenario.averageRankShift).toBe(expected.averageRankShift)
        expect(scenario.sensitiveRegions.map(({ regionId, rankShift }) => ({ regionId, rankShift }))).toEqual(
          expected.sensitiveRegions,
        )
      }
    },
    FULL_PASS_TIMEOUT_MS,
  )
})

describe('perturbed weights', () => {
  it('move every weight, however small', () => {
    const [a, b] = METRICS.map((metric) => metric.key)
    for (const weight of [1, 3, -2, 40]) {
      const weights = { ...ZERO_WEIGHTS, [a]: weight, [b]: weight }
      for (const trial of perturbedTrialWeights(weights, METRICS)) {
        for (const key of [a, b]) {
          expect(trial[key]).not.toBe(weight)
          expect(Math.abs(trial[key] / weight - 1)).toBeLessThanOrEqual(0.15)
        }
      }
    }
  })
})

describe('a scenario comparison without trials', () => {
  const settings = { ...baseSettings, sensitivity: false }
  const compare = (scoredRegions: ScoredBoundaryRegion[], trials: TrialRegion[][], sensitivity: boolean) =>
    scenarioComparisonOf({ label: 'Reference', referenceRegionScores: [], scoredRegions, trials, sensitivity })

  it('reports no stability when sensitivity testing is off or nothing is ranked', () => {
    const scored = plain(mixedWeights, settings).slice(0, 20)
    for (const result of [compare(scored, [scored], false), compare(scored, [], true), compare([], [[]], true)]) {
      expect(result.stableTopShare).toBeNull()
      expect(result.averageRankShift).toBeNull()
    }
  })
})
