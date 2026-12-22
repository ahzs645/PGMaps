import type { ScoreAggregationMethod, ScoreMetricDefinition, ScoreMetricWeightMap } from '../types'
import { equationTermEffect, type TermEffect } from './termEffect'

export interface EquationTerm {
  metric: ScoreMetricDefinition
  weight: number
  effect: TermEffect
  /** Part of the weight that reaches the score, 0 to 1; `null` where the method does not read weights. */
  share: number | null
}

export type EquationGroupKey = 'higher' | 'lower' | 'counted' | 'unused'

export interface EquationGroup {
  key: EquationGroupKey
  label: string
  /** The group's terms together, 0 to 1; `null` where the method does not read weights. */
  share: number | null
  terms: EquationTerm[]
}

const GROUP_LABELS: Record<EquationGroupKey, string> = {
  higher: 'Higher values raise the score',
  lower: 'Lower values raise the score',
  counted: 'Counted by this method',
  unused: 'Not used by this method',
}

const groupKeyOf = ({ counted, raises }: TermEffect): EquationGroupKey =>
  !counted ? 'unused' : raises === 1 ? 'higher' : raises === -1 ? 'lower' : 'counted'

/**
 * The equation's active terms by what they do to the score under the chosen method, so an index
 * reads as "scores high where there is more of these and less of those". Terms keep the order given.
 */
export function groupEquationTerms(
  metrics: readonly ScoreMetricDefinition[],
  weights: ScoreMetricWeightMap,
  aggregation: ScoreAggregationMethod,
): EquationGroup[] {
  const active = metrics
    .filter((metric) => (weights[metric.key] ?? 0) !== 0)
    .map((metric) => {
      const weight = weights[metric.key]
      return { metric, weight, effect: equationTermEffect(aggregation, metric, weight) }
    })
  const weighed = ({ counted, usesWeight }: TermEffect) => counted && usesWeight
  const total = active.reduce((sum, { weight, effect }) => (weighed(effect) ? sum + Math.abs(weight) : sum), 0)
  const terms = active.map(
    (term): EquationTerm => ({
      ...term,
      share: weighed(term.effect) && total > 0 ? Math.abs(term.weight) / total : null,
    }),
  )
  return (Object.keys(GROUP_LABELS) as EquationGroupKey[]).flatMap((key) => {
    const own = terms.filter((term) => groupKeyOf(term.effect) === key)
    if (!own.length) return []
    const share = own.every((term) => term.share !== null)
      ? own.reduce((sum, term) => sum + (term.share ?? 0), 0)
      : null
    return [{ key, label: GROUP_LABELS[key], share, terms: own }]
  })
}
