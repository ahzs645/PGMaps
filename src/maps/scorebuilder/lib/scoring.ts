import {
  calculateIndexRows,
  buildMetricRanges as buildIndexMetricRanges,
  buildMetricValueLists as buildIndexMetricValueLists,
  computeDataCoverageScore as computeIndexDataCoverageScore,
  findMeasurableMetricKeys as findIndexMeasurableMetricKeys,
} from '@pgmaps/geo-toolkit/index-lab/scoring'
import { normalizeWithMethod as normalizeWithIndexMethod } from '@pgmaps/geo-toolkit/index-lab/scoring'
export { clampScore, normalizeMetric } from '@pgmaps/geo-toolkit/index-lab/scoring'
import { CLIMATE_HEALTH_CATEGORIES, CLIMATE_HEALTH_CATEGORY_BY_METRIC } from '../constants/climateHealthMetrics'
import {
  SCORE_ACCESS_THRESHOLD_METRICS,
  SCORE_METRICS,
  createMetricValueMap,
  getScorePaletteOutputColor,
  type ScorePaletteProfile,
} from '../constants'
import type {
  RegionDataCounts,
  ScoredBoundaryRegion,
  ScoreBuilderRegion,
  ScoreMetricDefinition,
  ScoreMetricKey,
  ScoreMetricRangeMap,
  ScoreMetricValueMap,
  ScoreMetricWeightMap,
  ScoreMethodSettings,
} from '../types'
import { buildEquationModel, equationTerms } from './equationModel'
import { metricHasCoverage } from './metrics'
import { CUMULATIVE_BURDEN_GROUPS, type CumulativeBurdenGroup } from './termEffect'
import { pointContributions, type Contributions } from './termContributions'
import type { BcEnviroScreenSourceStatus } from './bcEnviroScreenRelease'

export interface RegionMetricRow {
  region: ScoreBuilderRegion
  metrics: ScoreMetricValueMap
  counts: RegionDataCounts
  bcEnviroScreenSourceStatuses?: Record<ScoreMetricKey, BcEnviroScreenSourceStatus>
}

export type MetricValueListMap = Record<ScoreMetricKey, number[]>
const DEFAULT_METRICS = SCORE_METRICS as ScoreMetricDefinition[]

/**
 * Share of the weighted metrics that have real data for this region.
 *
 * `measurableKeys` restricts the denominator to metrics that have data *somewhere*
 * in the current set. A metric that is dead everywhere — its data source is off, or
 * the dataset does not reach this boundary — contributes the same zero to every
 * region, so counting it would mark the whole map as uncovered instead of telling
 * regions apart, which is the only thing this score is for.
 */
export function computeDataCoverageScore(
  counts: RegionDataCounts,
  weights: ScoreMetricWeightMap,
  metrics: ScoreMetricDefinition[] = DEFAULT_METRICS,
  measurableKeys?: ReadonlySet<ScoreMetricKey>,
): number {
  return computeIndexDataCoverageScore(
    weights,
    metrics.map((metric) => metric.key),
    (key) => metricHasCoverage(key, counts),
    measurableKeys,
  )
}

/** Weighted metrics with data for at least one region in the current set. */
export function findMeasurableMetricKeys(
  rows: RegionMetricRow[],
  weights: ScoreMetricWeightMap,
  metrics: ScoreMetricDefinition[],
): Set<ScoreMetricKey> {
  return findIndexMeasurableMetricKeys(
    rows,
    weights,
    metrics.map((metric) => metric.key),
    (row, key) => metricHasCoverage(key, row.counts),
  )
}

export function buildMetricRanges(
  rows: RegionMetricRow[],
  metrics: ScoreMetricDefinition[] = DEFAULT_METRICS,
): ScoreMetricRangeMap {
  return buildIndexMetricRanges(
    rows,
    metrics.map((metric) => metric.key),
    (row) => row.metrics,
  )
}

export function buildMetricValueLists(
  rows: RegionMetricRow[],
  metrics: ScoreMetricDefinition[] = DEFAULT_METRICS,
): MetricValueListMap {
  return buildIndexMetricValueLists(
    rows,
    metrics.map((metric) => metric.key),
    (row) => row.metrics,
  )
}

/** Index of the first entry of a sorted list that is not below `value` (or, `after`, not above it). */
function lowerBound(sorted: readonly number[], value: number, after = false): number {
  let low = 0
  let high = sorted.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if (sorted[middle] < value || (after && sorted[middle] === value)) low = middle + 1
    else high = middle
  }
  return low
}

/**
 * `normalizeWithMethod` from the toolkit, with its percentile found by binary search in the
 * sorted value list instead of filtering the whole list. The toolkit's version costs
 * regions² per metric, which froze the page at a few thousand regions.
 */
export function normalizeWithMethod(
  value: number,
  values: readonly number[],
  range: { min: number; max: number },
  method: ScoreMethodSettings['normalization'],
): number {
  if (method !== 'percentile' || !Number.isFinite(value) || !values.length) {
    return normalizeWithIndexMethod(value, values, range, method)
  }
  const below = lowerBound(values, value)
  const equal = lowerBound(values, value, true) - below
  return Math.max(0, Math.min(1, (below + equal * 0.5) / values.length))
}

/** Per-metric mean and spread, so a z-score does not re-walk the list for every region. */
function zScoreOf(value: number, values: readonly number[], mean: number, stdDev: number): number {
  if (!Number.isFinite(value)) return 0
  if (!values.length || !Number.isFinite(stdDev) || stdDev <= 0) return 0.5
  return Math.max(0, Math.min(1, 0.5 + (value - mean) / stdDev / 6))
}

type NormalizationMethod = ScoreMethodSettings['normalization']
type NormalizedRows = Map<RegionMetricRow, ScoreMetricValueMap>

/** One table per value-list set and method: a metric's rank does not change between scoring passes. */
const normalizedRowCache = new WeakMap<MetricValueListMap, Map<NormalizationMethod, NormalizedRows>>()

/**
 * Every metric of every row, already normalized. The scoring passes behind one view (the
 * index, its stress tests, the scenario comparison) then cost regions × metrics each rather
 * than regions² × metrics for the methods that need the whole value list, and nothing at all
 * is normalized again when only a weight changes.
 */
function normalizedRows(
  rows: RegionMetricRow[],
  metricKeys: ScoreMetricKey[],
  metricValueLists: MetricValueListMap,
  metricRanges: ScoreMetricRangeMap,
  method: NormalizationMethod,
): NormalizedRows {
  const byMethod = normalizedRowCache.get(metricValueLists) ?? new Map<NormalizationMethod, NormalizedRows>()
  normalizedRowCache.set(metricValueLists, byMethod)
  const cached = byMethod.get(method)
  if (cached && rows.every((row) => cached.has(row))) return cached

  const statistics = new Map(
    metricKeys.map((key) => {
      const values = metricValueLists[key] ?? []
      const mean = values.reduce((sum, value) => sum + value, 0) / (values.length || 1)
      const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length || 1)
      return [key, { values, mean, stdDev: Math.sqrt(variance) }] as const
    }),
  )
  const table: NormalizedRows = new Map()
  for (const row of rows) {
    const normalized = {} as ScoreMetricValueMap
    for (const key of metricKeys) {
      const { values, mean, stdDev } = statistics.get(key)!
      normalized[key] =
        method === 'zScore'
          ? zScoreOf(row.metrics[key], values, mean, stdDev)
          : normalizeWithMethod(row.metrics[key], values, metricRanges[key], method)
    }
    table.set(row, normalized)
  }
  byMethod.set(method, table)
  return table
}

const UNIT_RANGE = { min: 0, max: 1 }

interface ScoringInput {
  rows: RegionMetricRow[]
  weights: ScoreMetricWeightMap
  settings: ScoreMethodSettings
  metricRanges: ScoreMetricRangeMap
  metricValueLists: MetricValueListMap
  metrics?: ScoreMetricDefinition[]
}

/**
 * The toolkit's index calculation over `scoredKeys`. With `prepareAll` every method reads the
 * normalized table, so a pass costs regions × scored metrics; without it only the methods that
 * need the whole value list do (the toolkit's own percentile is regions² per metric). Handing
 * the toolkit finished 0-1 values under min-max over the unit range leaves them unchanged:
 * `(v - 0) / (1 - 0)` is `v`, so either way gives the same normalized values to the digit.
 */
function indexCalculations(
  { rows, weights, settings, metricRanges, metricValueLists, metrics = DEFAULT_METRICS }: ScoringInput,
  {
    prepareAll,
    activeOnly,
    standings,
  }: { prepareAll: boolean; activeOnly: boolean; standings?: Map<RegionMetricRow, Contributions> },
) {
  const metricKeys = metrics.map((metric) => metric.key)
  const { normalization } = settings
  const prepared =
    prepareAll ||
    normalization === 'percentile' ||
    normalization === 'zScore' ||
    settings.aggregation === 'climateHealthCategories'
      ? normalizedRows(rows, metricKeys, metricValueLists, metricRanges, normalization)
      : null
  // The climate-health index standardizes each category's score over every region before it
  // weights them, so it is worked out for the whole set here and only read per region below.
  const climateHealthScores =
    settings.aggregation === 'climateHealthCategories' && prepared
      ? climateHealthIndexScores(
          rows,
          (row) => prepared.get(row) ?? row.metrics,
          weights,
          settings.climateHealth,
          standings,
        )
      : null
  // A metric with no weight adds a contribution of +0 and takes no part in the product, the
  // coverage share or (but under access threshold, which may read every access metric) the
  // aggregate, so leaving it out changes no score.
  const scoredKeys =
    activeOnly && settings.aggregation !== 'accessThreshold'
      ? metricKeys.filter((key) => (weights[key] ?? 0) !== 0)
      : metricKeys
  return calculateIndexRows({
    rows,
    weights,
    metricKeys: scoredKeys,
    getValues: (row) => prepared?.get(row) ?? row.metrics,
    normalization: prepared ? 'minMax' : normalization,
    missingData: settings.missingData,
    aggregation: settings.aggregation === 'geometric' ? 'geometric' : 'additive',
    metricRanges: prepared
      ? (Object.fromEntries(scoredKeys.map((key) => [key, UNIT_RANGE])) as ScoreMetricRangeMap)
      : metricRanges,
    metricValueLists,
    hasCoverage: (row, key) => metricHasCoverage(key, row.counts),
    aggregate: climateHealthScores
      ? ({ row }) => climateHealthScores.get(row) ?? 0
      : settings.aggregation === 'accessThreshold' || settings.aggregation === 'cumulativeBurden'
        ? ({ row, normalizedMetrics }) => {
            const fullNormalizedMetrics = { ...createMetricValueMap(0), ...normalizedMetrics }
            return settings.aggregation === 'accessThreshold'
              ? calculateAccessThresholdScore(fullNormalizedMetrics, row.metrics, weights, settings)
              : calculateCumulativeBurden(fullNormalizedMetrics, weights, metrics)
          }
        : undefined,
  })
}

/** Index order: score, then overall density, then name. */
function compareRanked(
  a: { score: number; metrics: ScoreMetricValueMap; region: ScoreBuilderRegion },
  b: { score: number; metrics: ScoreMetricValueMap; region: ScoreBuilderRegion },
): number {
  if (b.score !== a.score) return b.score - a.score
  if (b.metrics.overallDensity !== a.metrics.overallDensity) return b.metrics.overallDensity - a.metrics.overallDensity
  return a.region.name.localeCompare(b.region.name)
}

/** A region's place in one scoring pass: what the stress tests and scenario trials read. */
export interface RankedRegionScore {
  region: ScoreBuilderRegion
  metrics: ScoreMetricValueMap
  score: number
}

/**
 * The regions of `scoreRegionRows` in the same order with the same scores, and nothing else:
 * no normalized values, contributions, colours or coverage. The stress tests and scenario trials
 * read only the order and the score, and run dozens of passes for each weight change.
 */
export function rankRegionScores(input: ScoringInput): RankedRegionScore[] {
  return indexCalculations(input, { prepareAll: true, activeOnly: true })
    .map(({ row, score }) => ({ region: row.region, metrics: row.metrics, score }))
    .sort(compareRanked)
}

export function scoreRegionRows({
  paletteProfile,
  ...input
}: ScoringInput & { paletteProfile: ScorePaletteProfile }): ScoredBoundaryRegion[] {
  const { settings, weights, metrics = DEFAULT_METRICS } = input
  const standings = new Map<RegionMetricRow, Contributions>()
  const calculations = indexCalculations(input, { prepareAll: false, activeOnly: false, standings })
  const model = buildEquationModel({ metrics, weights, settings })
  const ranked = calculations.map(
    ({
      row,
      normalizedMetrics: calculatedMetrics,
      contributions: calculatedContributions,
      score,
      dataCoverageScore,
    }) => {
      const normalizedMetrics = { ...createMetricValueMap(0), ...calculatedMetrics }
      const contributions = {
        ...createMetricValueMap(0),
        ...(settings.aggregation === 'additive'
          ? calculatedContributions
          : settings.aggregation === 'climateHealthCategories'
            ? standings.get(row)
            : settings.aggregation === 'accessThreshold'
              ? accessContributions(model, normalizedMetrics, row.metrics, settings, score / 100)
              : pointContributions(model, (key) => normalizedMetrics[key], score / 100)),
      } as ScoreMetricValueMap

      return {
        ...row,
        normalizedMetrics,
        contributions,
        score,
        scoreColor: getScorePaletteOutputColor(score, paletteProfile, settings.visualOutput),
        rank: 0,
        dataCoverageScore,
        rankConfidence: 'Stable priority' as const,
        rankInterval: [0, 0],
        scoreInterval: [score, score] as [number, number],
        comparisonUniverseLabel: getComparisonUniverseLabel(row.region.source, row.region.level),
        equityAudit: {
          referenceRank: null,
          rankDelta: 0,
          referenceScore: null,
          deprivationQuintile: null,
          burdenOverlap: 0,
          cutoffWarning: null,
        },
        scoreMethodLabel:
          settings.aggregation === 'accessThreshold'
            ? `Access threshold: ${settings.accessThreshold.minimumHits}+ indicators at ${(settings.accessThreshold.minimumAccess * 100).toFixed(0)}%+`
            : undefined,
      }
    },
  )

  ranked.sort(compareRanked)

  return ranked.map((row, index) => ({ ...row, rank: index + 1, rankInterval: [index + 1, index + 1] }))
}

function calculateAccessThresholdScore(
  normalizedMetrics: ScoreMetricValueMap,
  rawMetrics: ScoreMetricValueMap,
  weights: ScoreMetricWeightMap,
  settings: ScoreMethodSettings,
): number {
  const activeAccessMetrics = SCORE_ACCESS_THRESHOLD_METRICS.filter((metric) => weights[metric] !== 0)
  const evaluatedMetrics = activeAccessMetrics.length > 0 ? activeAccessMetrics : SCORE_ACCESS_THRESHOLD_METRICS
  const threshold = settings.accessThreshold.minimumAccess
  const minimumHits = Math.max(1, Math.min(settings.accessThreshold.minimumHits, evaluatedMetrics.length))
  const hits = evaluatedMetrics.filter((metric) =>
    passesAccess(metric, normalizedMetrics, rawMetrics, threshold),
  ).length
  return Math.max(0, Math.min(1, hits / minimumHits))
}

function passesAccess(
  metric: ScoreMetricKey,
  normalizedMetrics: ScoreMetricValueMap,
  rawMetrics: ScoreMetricValueMap,
  threshold: number,
): boolean {
  const raw = rawMetrics[metric]
  return (Number.isFinite(raw) ? raw : normalizedMetrics[metric]) >= threshold
}

/** The passed checks share the score between them. */
function accessContributions(
  model: ReturnType<typeof buildEquationModel>,
  normalizedMetrics: ScoreMetricValueMap,
  rawMetrics: ScoreMetricValueMap,
  settings: ScoreMethodSettings,
  score: number,
): Contributions {
  const passed = equationTerms(model).filter(({ metric }) =>
    passesAccess(metric.key, normalizedMetrics, rawMetrics, settings.accessThreshold.minimumAccess),
  )
  return Object.fromEntries(passed.map(({ metric }) => [metric.key, score / passed.length]))
}

function getComparisonUniverseLabel(source: ScoreBuilderRegion['source'], level: ScoreBuilderRegion['level']): string {
  const sourceLabel =
    source === 'bcHealth'
      ? 'BC health regions'
      : source === 'regionalDistrict'
        ? 'BC regional districts'
        : source === 'cityCommunity'
          ? 'CityPG community polygons'
          : source === 'cityPG'
            ? 'CityPG school catchments'
            : source === 'watershed'
              ? 'BC Freshwater Atlas watershed boundaries'
              : source === 'census'
                ? level === 'db'
                  ? 'Prince George dissemination blocks'
                  : 'BC census regions'
                : 'selected boundary regions'
  return `Scores are relative to ${sourceLabel} at the currently loaded ${level} boundary level; filters do not redefine percentiles.`
}

function metricPressureValue(metric: ScoreMetricDefinition, normalizedValue: number): number {
  return metric.direction === 'higherIsWorse' ? normalizedValue : 1 - normalizedValue
}

function weightedAverage(values: Array<{ value: number; weight: number }>): number {
  const totalWeight = values.reduce((sum, item) => sum + item.weight, 0)
  if (totalWeight <= 0) return 0
  return values.reduce((sum, item) => sum + item.value * item.weight, 0) / totalWeight
}

/**
 * The climate-health vulnerability index of every region, as the VCH/Fraser Health report built it:
 * each category's score is the weighted mean of its indicators (already normalized; a negative
 * weight reads an indicator the other way), standardized over the regions with data, and the index
 * is the categories' weighted sum. A region's score is its mid-rank percentile among those regions,
 * so 0.2, 0.4, 0.6 and 0.8 are the report's quintile breaks. Regions without the data score 0.
 */
export function climateHealthIndexScores(
  rows: readonly RegionMetricRow[],
  normalizedOf: (row: RegionMetricRow) => ScoreMetricValueMap,
  weights: ScoreMetricWeightMap,
  settings: ScoreMethodSettings['climateHealth'],
  /** Filled with how far each indicator puts a region above or below the average one, before the ranking. */
  standings?: Map<RegionMetricRow, Contributions>,
): Map<RegionMetricRow, number> {
  const scores = new Map<RegionMetricRow, number>(rows.map((row) => [row, 0]))
  const covered = rows.filter((row) => row.counts.climateHealthJoinedCount > 0)
  const categories = CLIMATE_HEALTH_CATEGORIES.map((category) => ({
    category,
    weight: Math.max(0, settings.categoryWeights[category] ?? 0),
    terms: [...CLIMATE_HEALTH_CATEGORY_BY_METRIC]
      .filter(([key, entry]) => entry === category && (weights[key] ?? 0) !== 0)
      .map(([key]) => ({ key, weight: weights[key] })),
  })).filter((entry) => entry.weight > 0 && entry.terms.length > 0)
  const totalCategoryWeight = categories.reduce((sum, entry) => sum + entry.weight, 0)
  if (!covered.length || totalCategoryWeight <= 0) return scores

  const combined = new Map<RegionMetricRow, number>(covered.map((row) => [row, 0]))
  for (const { weight: categoryWeight, terms } of categories) {
    const termWeight = terms.reduce((sum, term) => sum + Math.abs(term.weight), 0)
    const raw = covered.map((row) => {
      const values = normalizedOf(row)
      return (
        terms.reduce((sum, term) => {
          const value = Number.isFinite(values[term.key]) ? values[term.key] : 0.5
          return sum + Math.abs(term.weight) * (term.weight >= 0 ? value : 1 - value)
        }, 0) / termWeight
      )
    })
    const mean = raw.reduce((sum, value) => sum + value, 0) / raw.length
    const spread = Math.sqrt(raw.reduce((sum, value) => sum + (value - mean) ** 2, 0) / raw.length)
    covered.forEach((row, index) => {
      const z = spread > 0 ? (raw[index] - mean) / spread : 0
      combined.set(row, combined.get(row)! + (categoryWeight / totalCategoryWeight) * z)
    })
    if (standings && spread > 0) {
      const scale = categoryWeight / totalCategoryWeight / termWeight / spread
      for (const { key, weight } of terms) {
        const readings = covered.map((row) => {
          const value = normalizedOf(row)[key]
          return Number.isFinite(value) ? value : 0.5
        })
        const average = readings.reduce((sum, value) => sum + value, 0) / readings.length
        covered.forEach((row, index) => {
          const parts: Contributions = standings.get(row) ?? {}
          parts[key] = weight * scale * (readings[index] - average)
          standings.set(row, parts)
        })
      }
    }
  }

  const sorted = [...combined.values()].sort((a, b) => a - b)
  for (const [row, value] of combined) {
    const below = lowerBound(sorted, value)
    const equal = lowerBound(sorted, value, true) - below
    scores.set(row, (below + equal / 2) / sorted.length)
  }
  return scores
}

function calculateCumulativeBurden(
  normalizedMetrics: ScoreMetricValueMap,
  weights: ScoreMetricWeightMap,
  metrics: readonly ScoreMetricDefinition[],
): number {
  const groups: Record<CumulativeBurdenGroup, Array<{ value: number; weight: number }>> = {
    burden: [],
    vulnerability: [],
    adaptiveGap: [],
  }
  for (const metric of metrics) {
    const weight = Math.abs(weights[metric.key] ?? 0)
    const group = CUMULATIVE_BURDEN_GROUPS[metric.component]
    if (weight > 0 && group)
      groups[group].push({ value: metricPressureValue(metric, normalizedMetrics[metric.key]), weight })
  }

  const burden = weightedAverage(groups.burden)
  const vulnerability = weightedAverage(groups.vulnerability)
  const adaptiveGap = weightedAverage(groups.adaptiveGap)
  return Math.max(0, Math.min(1, Math.sqrt(burden * Math.max(vulnerability, adaptiveGap))))
}
