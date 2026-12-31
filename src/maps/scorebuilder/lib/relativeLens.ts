/**
 * The map's "compare to" lens: every region coloured relative to one region, the one pinned (the
 * selection), else the one under the pointer, else the last one that was. After
 * migrationpatterns.org: the class breaks are worked out once for the whole set of regions (here
 * from sampled pairs), not for the hovered region, so a colour means the same thing wherever the
 * pointer goes, and only the hovered region changes what is compared.
 */
import type { ScoreMetricKey, ScoreMetricWeightMap } from '../types'
import type { CommuteDirection } from './commuteLens'

export type RelativeLensMode = 'off' | 'difference' | 'similarity' | CommuteDirection
/** The modes that compare scores or profiles (the commuting modes compare places by flows). */
export type ScoreLensMode = 'difference' | 'similarity'

export const isCommuteMode = (mode: RelativeLensMode): mode is CommuteDirection =>
  mode === 'commuteOut' || mode === 'commuteIn'

export const RELATIVE_LENS_MODES: Array<{
  value: RelativeLensMode
  label: string
  description: string
  /** Shown only where regions map to census subdivisions and the commuting flows loaded. */
  commuting?: boolean
}> = [
  { value: 'off', label: 'Off', description: 'Colour regions by their own score.' },
  {
    value: 'difference',
    label: 'Score vs hovered',
    description: 'How much higher or lower each region scores than the hovered one.',
  },
  {
    value: 'similarity',
    label: 'Similar to hovered',
    description: 'How alike each region is to the hovered one across the weighted indicators.',
  },
  {
    value: 'commuteOut',
    label: 'Where residents work',
    description:
      "Share of the hovered place's commuters who work in each place (2021 Census, by census subdivision: every DA of a municipality shares its colour).",
    commuting: true,
  },
  {
    value: 'commuteIn',
    label: 'Where workers live',
    description:
      'Share of the people working in the hovered place who live in each place (2021 Census, BC residents, by census subdivision).',
    commuting: true,
  },
]

/** One region's place in the lens: its score (0-1) and its normalized indicator values. */
export interface RelativeLensRegion {
  id: string
  score: number
  normalizedMetrics: Readonly<Record<ScoreMetricKey, number>>
}

export interface RelativeLensClasses {
  /** Upper bounds of every class but the last, ascending. */
  breaks: number[]
  colors: string[]
  labels: string[]
}

/** Lower scores blue, higher red, about the same pale: seven classes. */
const DIFFERENCE_COLORS = ['#2166ac', '#67a9cf', '#d1e5f0', '#f7f7f7', '#fddbc7', '#ef8a62', '#b2182b']
/** Most alike darkest: six classes. */
const SIMILARITY_COLORS = ['#00441b', '#1b7837', '#5aae61', '#a6dba0', '#d9f0d3', '#f7f7f7']
const SIMILARITY_SHARES = [0.05, 0.15, 0.3, 0.5, 0.75]
/** Shares of sampled pairs whose score gap is under each break: 10% "within", 30% and 60% beyond. */
const DIFFERENCE_SHARES = [0.1, 0.3, 0.6]
/** The compared region itself. */
export const RELATIVE_LENS_ACTIVE_COLOR = '#111827'
const PAIR_SAMPLE = 4000

/** A fixed sequence of index pairs: the same regions give the same breaks on every render. */
function samplePairs(count: number): Array<[number, number]> {
  const pairs: Array<[number, number]> = []
  if (count < 2) return pairs
  const total = (count * (count - 1)) / 2
  if (total <= PAIR_SAMPLE) {
    for (let a = 0; a < count; a += 1) for (let b = a + 1; b < count; b += 1) pairs.push([a, b])
    return pairs
  }
  let seed = 2654435761
  const next = () => {
    seed = (Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x9e3779b9) >>> 0
    return seed / 4294967296
  }
  while (pairs.length < PAIR_SAMPLE) {
    const a = Math.floor(next() * count)
    const b = Math.floor(next() * count)
    if (a !== b) pairs.push([a, b])
  }
  return pairs
}

function quantile(sorted: readonly number[], share: number): number {
  if (!sorted.length) return 0
  const position = Math.min(sorted.length - 1, Math.max(0, share * (sorted.length - 1)))
  const low = Math.floor(position)
  const high = Math.ceil(position)
  return sorted[low] + (sorted[high] - sorted[low]) * (position - low)
}

/** Strictly ascending breaks: ties (many equal distances) would leave a class that nothing can fall in. */
function ascending(values: number[]): number[] {
  const result: number[] = []
  for (const value of values) {
    const floor = result.length ? result[result.length - 1] + 1e-9 : -Infinity
    result.push(Math.max(value, floor))
  }
  return result
}

const weightedKeys = (weights: ScoreMetricWeightMap) =>
  Object.entries(weights).filter(([, weight]) => Number.isFinite(weight) && weight !== 0) as Array<
    [ScoreMetricKey, number]
  >

/**
 * How unalike two regions are, 0 (the same) to 1: the weighted root-mean-square gap of their
 * normalized values over the weighted indicators. A missing value counts as no gap.
 */
export function profileDistance(
  a: RelativeLensRegion['normalizedMetrics'],
  b: RelativeLensRegion['normalizedMetrics'],
  weights: ScoreMetricWeightMap,
): number {
  let sum = 0
  let total = 0
  for (const [key, weight] of weightedKeys(weights)) {
    const size = Math.abs(weight)
    const gap = (a[key] ?? Number.NaN) - (b[key] ?? Number.NaN)
    total += size
    if (Number.isFinite(gap)) sum += size * gap * gap
  }
  return total > 0 ? Math.sqrt(sum / total) : 0
}

/** The lens's classes for this set of regions and weights: fixed while only the hovered region changes. */
export function relativeLensClasses(
  mode: ScoreLensMode,
  regions: readonly RelativeLensRegion[],
  weights: ScoreMetricWeightMap,
): RelativeLensClasses {
  const pairs = samplePairs(regions.length)
  if (mode === 'difference') {
    const gaps = pairs.map(([a, b]) => Math.abs(regions[a].score - regions[b].score)).sort((x, y) => x - y)
    const [near, mid, far] = ascending(DIFFERENCE_SHARES.map((share) => quantile(gaps, share)))
    const breaks = [-far, -mid, -near, near, mid, far].map((value) => Math.round(value * 1000) / 1000)
    const points = (value: number) => `${Math.round(Math.abs(value) * 100)}`
    return {
      breaks,
      colors: DIFFERENCE_COLORS,
      labels: [
        `${points(far)}+ points lower`,
        `${points(mid)}-${points(far)} lower`,
        `${points(near)}-${points(mid)} lower`,
        `Within ${points(near)} points`,
        `${points(near)}-${points(mid)} higher`,
        `${points(mid)}-${points(far)} higher`,
        `${points(far)}+ points higher`,
      ],
    }
  }
  const distances = pairs
    .map(([a, b]) => profileDistance(regions[a].normalizedMetrics, regions[b].normalizedMetrics, weights))
    .sort((x, y) => x - y)
  const breaks = ascending(SIMILARITY_SHARES.map((share) => quantile(distances, share)))
  return {
    breaks,
    colors: SIMILARITY_COLORS,
    labels: [
      'Most alike (closest 5% of pairs)',
      'Very alike (5-15%)',
      'Alike (15-30%)',
      'Somewhat alike (30-50%)',
      'Less alike (50-75%)',
      'Least alike (farthest 25%)',
    ],
  }
}

/** The class a value falls in: the first break it does not exceed, else the last class. */
export function relativeLensClass(value: number, breaks: readonly number[]): number {
  for (let index = 0; index < breaks.length; index += 1) if (value <= breaks[index]) return index
  return breaks.length
}

/**
 * Every region's class relative to `activeId`, keyed by region id, for MapLibre feature state
 * (`relClass`); the active region is -2. Empty when nothing is active or it is not in the set.
 */
export function relativeLensFeatureState(
  mode: 'off' | ScoreLensMode,
  regions: readonly RelativeLensRegion[],
  activeId: string | null,
  weights: ScoreMetricWeightMap,
  classes: RelativeLensClasses | null,
): Record<string, { relClass: number }> {
  if (mode === 'off' || !activeId || !classes) return {}
  const active = regions.find((region) => region.id === activeId)
  if (!active) return {}
  const state: Record<string, { relClass: number }> = {}
  for (const region of regions) {
    if (region.id === activeId) {
      state[region.id] = { relClass: -2 }
      continue
    }
    const value =
      mode === 'difference'
        ? region.score - active.score
        : profileDistance(region.normalizedMetrics, active.normalizedMetrics, weights)
    state[region.id] = { relClass: relativeLensClass(value, classes.breaks) }
  }
  return state
}

/** The fill colour: the lens's class where a region has one, else `fallback` (the score colour). */
export function relativeLensFillColor(classes: RelativeLensClasses, fallback: unknown): unknown[] {
  const cases = classes.colors.flatMap((color, index) => [index, color])
  return ['match', ['coalesce', ['feature-state', 'relClass'], -1], -2, RELATIVE_LENS_ACTIVE_COLOR, ...cases, fallback]
}
