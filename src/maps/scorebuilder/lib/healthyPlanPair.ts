import { SCORE_METRICS } from '../constants'
import type { ScoreMetricDefinition, ScoreMetricWeightMap, ScoreMethodSettings } from '../types'

/** Which metrics can stand for the people side and the place side of the HealthyPlan-style pair, and which two do. */
export function isHealthyPlanDemographicMetric(metric: ScoreMetricDefinition): boolean {
  return metric.component === 'sensitivity' || metric.category === 'demographics' || metric.category === 'deprivation'
}

export function isHealthyPlanEnvironmentMetric(metric: ScoreMetricDefinition): boolean {
  return (
    metric.component === 'environmentalBurden' ||
    metric.component === 'serviceAccess' ||
    metric.component === 'adaptiveCapacity' ||
    metric.category === 'airQuality' ||
    metric.category === 'parksRec' ||
    metric.category === 'heatShade' ||
    metric.category === 'transit' ||
    metric.category === 'walkability'
  )
}

/** The chosen pair; where one is not chosen, the heaviest weighted metric that can stand for it. */
export function healthyPlanPair(
  weights: ScoreMetricWeightMap,
  chosen: { [K in keyof ScoreMethodSettings['healthyPlanPriority']]?: string | null },
): { demographicMetric: ScoreMetricDefinition | null; environmentMetric: ScoreMetricDefinition | null } {
  const byWeight = (left: ScoreMetricDefinition, right: ScoreMetricDefinition) =>
    Math.abs(weights[right.key]) - Math.abs(weights[left.key])
  const active = SCORE_METRICS.filter((metric) => (weights[metric.key] ?? 0) !== 0)
  const inferredDemographic = active.filter(isHealthyPlanDemographicMetric).sort(byWeight)[0] ?? null
  const inferredEnvironment =
    active
      .filter(isHealthyPlanEnvironmentMetric)
      .filter((metric) => metric.key !== inferredDemographic?.key)
      .sort(byWeight)[0] ?? null
  return {
    demographicMetric: SCORE_METRICS.find((metric) => metric.key === chosen.demographicMetric) ?? inferredDemographic,
    environmentMetric: SCORE_METRICS.find((metric) => metric.key === chosen.environmentMetric) ?? inferredEnvironment,
  }
}
