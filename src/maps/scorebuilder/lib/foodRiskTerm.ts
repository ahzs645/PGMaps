import { SCORE_METRICS } from '../constants'
import { equationTermEffect } from './termEffect'
import type { ScoreAggregationMethod } from '../types'
const FOOD_RISK_METRIC = SCORE_METRICS.find((metric) => metric.key === 'foodRiskScore')

export function showsFoodRisk(weight: number, aggregation: ScoreAggregationMethod) {
  return FOOD_RISK_METRIC != null && weight !== 0 && equationTermEffect(aggregation, FOOD_RISK_METRIC, weight).counted
}
