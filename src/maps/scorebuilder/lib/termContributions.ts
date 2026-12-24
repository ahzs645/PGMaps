import { METRIC_CATEGORY_LABELS, type ScoredBoundaryRegion, type ScoreMetricKey } from '../types'
import {
  equationGroups,
  equationTerms,
  type EquationGroup,
  type EquationModel,
  type EquationTerm,
} from './equationModel'

/**
 * What each term did to one area's score. The scoring methods combine their terms differently, so the
 * parts are worked out from the equation model, and always add up:
 *
 * - `points`: to the score itself (0 to 1). A weighted average splits by weight × reading. A product or a
 *   root of one splits evenly between its factors, then by weight × reading within each (Euler's theorem for
 *   a homogeneous function). A geometric mean splits what is missing from 1 by each term's part of the log
 *   (the log-mean Divisia split, Ang 2004), so a very low reading can take away more than its weight gives.
 * - `standing`: the method ranks the areas last, so no score is a sum of parts. What does add up is how far
 *   the area sits from the average area before the ranking, and a term can pull it either way.
 */
export type ContributionUnit = 'points' | 'standing'

export function contributionUnit(model: Pick<EquationModel, 'method'>): ContributionUnit {
  return model.method === 'climateHealthCategories' || model.method === 'modulePercentileRankedSum'
    ? 'standing'
    : 'points'
}

/** How high an area sits on a term in the direction that raises the score, 0 to 1. */
export const directedReading = (term: EquationTerm, normalized: number) =>
  term.effect.raises === -1 ? 1 - normalized : normalized

type Readings = (key: ScoreMetricKey) => number | null | undefined
export type Contributions = Partial<Record<ScoreMetricKey, number>>

const readTerm = (term: EquationTerm, normalized: Readings) => {
  const value = normalized(term.metric.key)
  return value === null || value === undefined || !Number.isFinite(value) ? null : directedReading(term, value)
}

/** Weighted mean of a group's readings, over the terms that have one. */
export function groupReading(group: EquationGroup, normalized: Readings): number | null {
  let sum = 0
  let weight = 0
  for (const term of group.terms) {
    const value = readTerm(term, normalized)
    if (value === null) continue
    const size = term.shareOfGroup ?? 1 / group.terms.length
    sum += size * value
    weight += size
  }
  return weight > 0 ? sum / weight : null
}

/** One factor of a product: its groups' weighted mean, split into what each term added to it. */
function splitFactor(groups: readonly EquationGroup[], normalized: Readings): { value: number; parts: Contributions } {
  const parts: Contributions = {}
  const read = groups.flatMap((group) => {
    const present = group.terms.flatMap((term) => {
      const value = readTerm(term, normalized)
      return value === null ? [] : [{ term, value, size: term.shareOfGroup ?? 0 }]
    })
    const size = present.reduce((sum, entry) => sum + entry.size, 0)
    return size > 0 && (group.share ?? 0) > 0 ? [{ share: group.share ?? 0, present, size }] : []
  })
  const total = read.reduce((sum, group) => sum + group.share, 0)
  let value = 0
  for (const group of read)
    for (const entry of group.present) {
      const part = (group.share / total) * (entry.size / group.size) * entry.value
      parts[entry.term.metric.key] = part
      value += part
    }
  return { value, parts }
}

/**
 * The parts of a `points` score, on the score's 0 to 1 scale. A weighted average's come straight from the
 * scoring, and a pair's from its two deciles; this covers the methods whose terms are not simply added.
 */
export function pointContributions(model: EquationModel, normalized: Readings, score: number): Contributions {
  const parts: Contributions = {}
  if (model.customFormula !== null || !(score > 0)) return parts
  if (model.method === 'geometric') {
    const terms = equationTerms(model)
    // The scoring keeps a reading of nothing at 0.01, so one zero cannot erase the rest.
    const logs = terms.map((term) => (term.share ?? 0) * Math.log(Math.max(0.01, readTerm(term, normalized) ?? 0.01)))
    const total = logs.reduce((sum, value) => sum + value, 0)
    terms.forEach((term, index) => {
      parts[term.metric.key] = (term.share ?? 0) - (total < 0 ? ((1 - score) * logs[index]) / total : 0)
    })
    return parts
  }
  if (model.layout !== 'product' && model.layout !== 'higherOf') return parts
  const factors =
    model.layout === 'product'
      ? model.rows.map((row) => splitFactor(row.groups, normalized))
      : model.rows.map((row) =>
          row.groups
            .map((group) => splitFactor([group], normalized))
            .reduce((best, next) => (next.value > best.value ? next : best)),
        )
  for (const factor of factors) {
    if (!(factor.value > 0)) continue
    for (const [key, part] of Object.entries(factor.parts) as [ScoreMetricKey, number][])
      parts[key] = ((part / factor.value) * score) / factors.length
  }
  return parts
}

/** One part of an area's score, scored 0 to 100 on its own. */
export interface AreaPart {
  key: string
  label: string
  score: number
  /** Part of `shareOf`, 0 to 1; `null` where the method gives it none. */
  share: number | null
  shareOf: string
  metricCount: number
}

/**
 * The area's score on each part of the index: the method's own groups where it has them, and the metric
 * categories where the equation is one flat list. Empty for a checklist or a pair, which have no parts.
 */
export function areaParts(model: EquationModel, region: ScoredBoundaryRegion): AreaPart[] {
  if (model.layout === 'checklist' || model.layout === 'pair') return []
  const normalized: Readings = (key) =>
    region.bcEnviroScreen?.missingIndicators.includes(key) ? null : region.normalizedMetrics[key]
  const groups =
    model.method === 'additive' || model.method === 'geometric' ? categoryGroups(model) : equationGroups(model)
  return groups.map((group) => {
    const module = region.moduleScores?.find((entry) => entry.key === group.key)
    const value = module ? module.rank : (groupReading(group, normalized) ?? 0)
    return {
      key: group.key,
      label: group.label,
      score: Math.max(0, Math.min(100, value * 100)),
      share: model.layout === 'higherOf' ? null : group.share,
      shareOf: group.shareOf,
      metricCount: group.terms.length,
    }
  })
}

function categoryGroups(model: EquationModel): EquationGroup[] {
  const byCategory = new Map<string, EquationTerm[]>()
  for (const term of equationTerms(model))
    byCategory.set(term.metric.category, [...(byCategory.get(term.metric.category) ?? []), term])
  return [...byCategory].map(([category, terms]) => {
    const share = terms.reduce((sum, term) => sum + (term.share ?? 0), 0)
    return {
      key: category,
      label: METRIC_CATEGORY_LABELS[category as keyof typeof METRIC_CATEGORY_LABELS] ?? category,
      weight: null,
      share,
      shareOf: 'the score',
      terms: terms.map((term) => ({ ...term, shareOfGroup: share > 0 ? (term.share ?? 0) / share : null })),
    }
  })
}
