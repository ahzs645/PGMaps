import { SCORE_METRICS } from '../constants'
import { METRIC_PARTS } from '../constants/metricParts'
import type { ScoreMetricKey } from '../types'
import { getMetricFormat } from './metrics'
import type { RegionMetricRow } from './scoring'
import { seededRandom } from './spatialAutocorrelation'

export interface CorrelationStats {
  metricX: ScoreMetricKey
  metricY: ScoreMetricKey
  n: number
  pearson: number
  rSquared: number
  spearman: number
  slope: number
  intercept: number
  xMin: number
  xMax: number
  yMin: number
  yMax: number
}

export interface CorrelationPoint {
  regionId: string
  regionName: string
  x: number
  y: number
  yHat: number
  residual: number
}

export interface CorrelationResult {
  stats: CorrelationStats | null
  points: CorrelationPoint[]
  residualMaxAbs: number
  /** Residual that reaches full colour on the map; see `residualColorScale`. */
  residualScale: number
}

export interface MetricCorrelation {
  metricX: ScoreMetricKey
  metricY: ScoreMetricKey
  pearson: number
  rSquared: number
  spearman: number
  n: number
}

function mean(values: number[]): number {
  if (!values.length) return 0
  let sum = 0
  for (const value of values) sum += value
  return sum / values.length
}

function pearsonCoefficient(xs: number[], ys: number[]): number {
  if (xs.length < 2) return 0
  const meanX = mean(xs)
  const meanY = mean(ys)
  let num = 0
  let denomX = 0
  let denomY = 0
  for (let i = 0; i < xs.length; i += 1) {
    const dx = xs[i] - meanX
    const dy = ys[i] - meanY
    num += dx * dy
    denomX += dx * dx
    denomY += dy * dy
  }
  const denom = Math.sqrt(denomX * denomY)
  if (!Number.isFinite(denom) || denom <= 0) return 0
  return num / denom
}

function rankWithTies(values: number[]): number[] {
  const indexed = values.map((value, index) => ({ value, index }))
  indexed.sort((a, b) => a.value - b.value)
  const ranks = new Array<number>(values.length)
  let i = 0
  while (i < indexed.length) {
    let j = i
    while (j + 1 < indexed.length && indexed[j + 1].value === indexed[i].value) j += 1
    const averageRank = (i + j) / 2 + 1
    for (let k = i; k <= j; k += 1) ranks[indexed[k].index] = averageRank
    i = j + 1
  }
  return ranks
}

function spearmanCoefficient(xs: number[], ys: number[]): number {
  if (xs.length < 2) return 0
  return pearsonCoefficient(rankWithTies(xs), rankWithTies(ys))
}

function linearFit(xs: number[], ys: number[]): { slope: number; intercept: number } {
  if (xs.length < 2) return { slope: 0, intercept: ys.length ? ys[0] : 0 }
  const meanX = mean(xs)
  const meanY = mean(ys)
  let num = 0
  let den = 0
  for (let i = 0; i < xs.length; i += 1) {
    const dx = xs[i] - meanX
    num += dx * (ys[i] - meanY)
    den += dx * dx
  }
  if (den <= 0) return { slope: 0, intercept: meanY }
  const slope = num / den
  return { slope, intercept: meanY - slope * meanX }
}

export function computeCorrelation(
  rows: RegionMetricRow[],
  metricX: ScoreMetricKey,
  metricY: ScoreMetricKey,
): CorrelationResult {
  const xs: number[] = []
  const ys: number[] = []
  const sources: Array<{ regionId: string; regionName: string }> = []

  for (const row of rows) {
    const xValue = row.metrics[metricX]
    const yValue = row.metrics[metricY]
    if (!Number.isFinite(xValue) || !Number.isFinite(yValue)) continue
    xs.push(xValue)
    ys.push(yValue)
    sources.push({ regionId: row.region.id, regionName: row.region.name })
  }

  if (xs.length < 2) {
    return { stats: null, points: [], residualMaxAbs: 0, residualScale: 0 }
  }

  const pearson = pearsonCoefficient(xs, ys)
  const spearman = spearmanCoefficient(xs, ys)
  const { slope, intercept } = linearFit(xs, ys)

  let xMin = Infinity
  let xMax = -Infinity
  let yMin = Infinity
  let yMax = -Infinity
  for (let i = 0; i < xs.length; i += 1) {
    if (xs[i] < xMin) xMin = xs[i]
    if (xs[i] > xMax) xMax = xs[i]
    if (ys[i] < yMin) yMin = ys[i]
    if (ys[i] > yMax) yMax = ys[i]
  }

  let residualMaxAbs = 0
  const points: CorrelationPoint[] = sources.map((source, index) => {
    const x = xs[index]
    const y = ys[index]
    const yHat = slope * x + intercept
    const residual = y - yHat
    const absResidual = Math.abs(residual)
    if (absResidual > residualMaxAbs) residualMaxAbs = absResidual
    return { regionId: source.regionId, regionName: source.regionName, x, y, yHat, residual }
  })

  return {
    stats: {
      metricX,
      metricY,
      n: xs.length,
      pearson,
      rSquared: pearson * pearson,
      spearman,
      slope,
      intercept,
      xMin,
      xMax,
      yMin,
      yMax,
    },
    points,
    residualMaxAbs,
    residualScale: residualColorScale(points.map((point) => point.residual)),
  }
}

/**
 * The 90th percentile of the absolute residuals. Scaling colour to the largest residual
 * lets one or two outliers wash every other region out to near-white.
 */
export function residualColorScale(residuals: number[]): number {
  const sizes = residuals.map(Math.abs).sort((a, b) => a - b)
  if (!sizes.length) return 0
  const scale = sizes[Math.floor((sizes.length - 1) * 0.9)]
  return scale > 0 ? scale : sizes[sizes.length - 1]
}

/**
 * The strength of a relationship, from whichever of Pearson r and Spearman rho sees it,
 * plus a note when they disagree enough to change how the number should be read.
 */
export function describeAssociation(pearson: number, spearman: number): { strength: string; note: string | null } {
  const r = Math.abs(pearson)
  const rho = Math.abs(spearman)
  const size = Math.max(r, rho)
  const strength =
    size < 0.1 ? 'None' : size < 0.3 ? 'Weak' : size < 0.5 ? 'Moderate' : size < 0.7 ? 'Strong' : 'Very strong'
  if (rho - r >= 0.2) {
    return {
      strength,
      note: 'Regions rank alike but Pearson r is low, so outliers or a curved pattern are hiding it. Trust Spearman here.',
    }
  }
  if (r - rho >= 0.2) {
    return { strength, note: 'A few extreme regions are lifting Pearson r. Their ranks agree much less overall.' }
  }
  return { strength, note: null }
}

export function quantileBreaks(values: number[], n: number): number[] {
  if (n < 2 || values.length === 0) return []
  const sorted = [...values].sort((a, b) => a - b)
  const breaks: number[] = []
  for (let i = 1; i < n; i += 1) {
    const fractional = (i / n) * (sorted.length - 1)
    const lo = Math.floor(fractional)
    const hi = Math.ceil(fractional)
    const t = fractional - lo
    breaks.push(sorted[lo] * (1 - t) + sorted[hi] * t)
  }
  return breaks
}

export function bucketIndex(value: number, breaks: number[]): number {
  for (let i = 0; i < breaks.length; i += 1) {
    if (value <= breaks[i]) return i
  }
  return breaks.length
}

/**
 * Both metrics are per square kilometre. They share a divisor, so a small area reads high on both
 * and they correlate even when the counts themselves are unrelated.
 */
export function bothPerLandArea(metricX: ScoreMetricKey, metricY: ScoreMetricKey): boolean {
  return getMetricFormat(metricX) === 'density' && getMetricFormat(metricY) === 'density'
}

export interface StrongestPairs {
  /** Strongest first, and only those stronger than chance would give among this many. */
  pairs: MetricCorrelation[]
  compared: number
}

const SHUFFLES = 199
/** Multiplications the shuffles may take: about a tenth of a second. */
const SHUFFLE_BUDGET = 1e8
const CHANCE = 0.05

/** Fisher's z over its standard error, so pairs measured in different numbers of regions compare. */
function pairStrength(r: number, n: number): number {
  return Math.abs(Math.atanh(Math.max(-1, Math.min(1, r)))) * Math.sqrt(n - 3)
}

/** Centred to mean 0 and unit length, so the product of two is their Pearson r. */
function unitVector(values: number[]): Float64Array | null {
  const average = mean(values)
  const centred = Float64Array.from(values, (value) => value - average)
  let square = 0
  for (const value of centred) square += value * value
  if (!(square > 0)) return null
  const length = Math.sqrt(square)
  return centred.map((value) => value / length)
}

/**
 * How strong a pair must be to beat chance. Among a thousand pairs some correlate well with
 * nothing behind them, so the measure is the strongest pair of all when each pair's regions are
 * shuffled: 95% of shuffles have none above this limit. With many regions the shuffles would be
 * slow and the limit is small, so the normal tail bound stands in for them.
 */
function chanceLimit(vectors: Array<{ x: Float64Array; y: Float64Array }>, pairs: number): number {
  if (vectors.length < pairs) return Math.sqrt(2 * Math.log((2 * pairs) / CHANCE))
  const random = seededRandom(1)
  const strongest: number[] = []
  for (let shuffle = 0; shuffle < SHUFFLES; shuffle += 1) {
    // Pairs over the same number of regions share an order, which keeps related metrics related.
    const orders = new Map<number, number[]>()
    let most = 0
    for (const { x, y } of vectors) {
      let order = orders.get(x.length)
      if (!order) {
        order = Array.from(x, (_, index) => index)
        for (let i = order.length - 1; i > 0; i -= 1) {
          const j = Math.floor(random() * (i + 1))
          ;[order[i], order[j]] = [order[j], order[i]]
        }
        orders.set(x.length, order)
      }
      let r = 0
      for (let i = 0; i < x.length; i += 1) r += x[i] * y[order[i]]
      most = Math.max(most, pairStrength(r, x.length))
    }
    strongest.push(most)
  }
  strongest.sort((a, b) => a - b)
  return strongest[Math.ceil((1 - CHANCE) * (SHUFFLES + 1)) - 1]
}

/** Metrics built from one another, which correlate by design. */
const BUILT_TOGETHER = new Set(
  Object.entries(METRIC_PARTS).flatMap(([whole, parts]) => {
    const group = [whole, ...(parts ?? [])]
    return group.flatMap((a) => group.map((b) => `${a}|${b}`))
  }),
)

/** The pairs of metrics from different topics that correlate more strongly than chance would. */
export function strongestPairs(
  rows: RegionMetricRow[],
  { limit = 10, minN = 8 }: { limit?: number; minN?: number } = {},
): StrongestPairs {
  const metrics = SCORE_METRICS.flatMap(({ key, category }) => {
    const values = rows.map((row) => row.metrics[key])
    return values.filter(Number.isFinite).length >= minN ? [{ key, category, values }] : []
  })
  const paired = (a: readonly number[], b: readonly number[]) => {
    const xs: number[] = []
    const ys: number[] = []
    for (let row = 0; row < rows.length; row += 1) {
      if (!Number.isFinite(a[row]) || !Number.isFinite(b[row])) continue
      xs.push(a[row])
      ys.push(b[row])
    }
    return { xs, ys }
  }
  const candidates: Array<{ a: (typeof metrics)[number]; b: (typeof metrics)[number]; r: number; n: number }> = []
  // Kept only while the shuffles fit their budget: a large study area would hold hundreds of MB.
  const vectors: Array<{ x: Float64Array; y: Float64Array }> = []
  let work = 0
  metrics.forEach((a, i) => {
    for (const b of metrics.slice(i + 1)) {
      // Two metrics from one topic are usually views of the same data, so they would fill
      // the list with near-1.00 pairs that say nothing about how topics relate.
      if (a.category === b.category) continue
      if (BUILT_TOGETHER.has(`${a.key}|${b.key}`) || bothPerLandArea(a.key, b.key)) continue
      const { xs, ys } = paired(a.values, b.values)
      if (xs.length < minN) continue
      const x = unitVector(xs)
      const y = unitVector(ys)
      if (!x || !y) continue
      work += x.length * SHUFFLES
      if (work <= SHUFFLE_BUDGET) vectors.push({ x, y })
      else vectors.length = 0
      candidates.push({ a, b, r: pearsonCoefficient(xs, ys), n: xs.length })
    }
  })
  if (!candidates.length) return { pairs: [], compared: 0 }
  const needed = chanceLimit(vectors, candidates.length)
  return {
    pairs: candidates
      .filter(({ r, n }) => pairStrength(r, n) > needed)
      .sort((first, second) => Math.abs(second.r) - Math.abs(first.r))
      .slice(0, limit)
      .map(({ a, b, r, n }) => {
        const { xs, ys } = paired(a.values, b.values)
        const spearman = spearmanCoefficient(xs, ys)
        return { metricX: a.key, metricY: b.key, pearson: r, rSquared: r * r, spearman, n }
      }),
    compared: candidates.length,
  }
}
