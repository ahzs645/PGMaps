import { useMemo } from 'react'
import { foodRiskPoints, type FoodRiskPoints } from '../lib/foodRiskPoints'
import { showsFoodRisk } from '../lib/foodRiskTerm'
import type { ScoreAggregationMethod, ScoreMetricWeightMap } from '../types'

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
  const counted = showsFoodRisk(weights.foodRiskScore ?? 0, aggregation)
  const active = scoreMapShown && counted && restaurants.length > 0
  return useMemo(() => (active ? foodRiskPoints(restaurants) : null), [active, restaurants])
}
