import { useMemo } from 'react'
import { SCORE_METRICS } from '../constants'
import { foodRiskPoints, type FoodRiskPoints } from '../lib/foodRiskPoints'
import { equationTermEffect } from '../lib/termEffect'
import type { ScoreAggregationMethod, ScoreMetricWeightMap } from '../types'

const FOOD_RISK_METRIC = SCORE_METRICS.find((metric) => metric.key === 'foodRiskScore')

type Facility = Parameters<typeof foodRiskPoints>[0][number]

/**
 * The restaurants behind the food risk term, as map points, while the term reaches the
 * score: it has a weight, the method counts it, and the map shows the score (not a
 * density or correlation lens). `null` otherwise, so nothing is built or drawn.
 */
export function useFoodRiskPoints({
  restaurants,
  weights,
  aggregation,
  scoreMapShown,
}: {
  restaurants: readonly Facility[]
  weights: ScoreMetricWeightMap
  aggregation: ScoreAggregationMethod
  scoreMapShown: boolean
}): FoodRiskPoints | null {
  const weight = weights.foodRiskScore ?? 0
  const counted =
    FOOD_RISK_METRIC != null && weight !== 0 && equationTermEffect(aggregation, FOOD_RISK_METRIC, weight).counted
  const active = scoreMapShown && counted && restaurants.length > 0
  return useMemo(() => (active ? foodRiskPoints(restaurants) : null), [active, restaurants])
}
