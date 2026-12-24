import { BC_ENVIRO_SCREEN_METRICS } from '../constants/bcEnviroScreenMetrics'
import { CLIMATE_HEALTH_CATEGORY_BY_METRIC, CLIMATE_HEALTH_CATEGORY_LABELS } from '../constants/climateHealthMetrics'
import { SCORE_ACCESS_THRESHOLD_METRICS } from '../constants/metrics'
import type { ScoreAggregationMethod, ScoreMetricComponent, ScoreMetricDefinition } from '../types'

/**
 * What a scoring method does with one equation term: whether the term reaches the
 * score at all, whether its `+`/`−` sign is read, and whether the size of its weight
 * is. `equationModel.ts` builds the whole equation from it, and every view of an equation
 * reads that model. Rules mirror `scoring.ts`,
 * `modulePercentileScoring.ts` and `bcEnviroScreenScoring.ts`.
 */
export interface TermEffect {
  /** False when the method leaves the term out of the score. */
  counted: boolean
  /** True when flipping the sign changes the score. */
  usesSign: boolean
  /** True when the weight's size changes how much the term counts. */
  usesWeight: boolean
  /** Which way the term moves the score: `1` higher raises it, `-1` lower raises it, `null` neither or not a slope. */
  raises: 1 | -1 | null
  /** One plain sentence for the term's tooltip. */
  summary: string
  /** Why the sign cannot be flipped under this method, when it cannot. */
  signReason?: string
}

export type CumulativeBurdenGroup = 'burden' | 'vulnerability' | 'adaptiveGap'

/** The part of cumulative burden each component counts in; a component that is not here is left out. */
export const CUMULATIVE_BURDEN_GROUPS: Readonly<Partial<Record<ScoreMetricComponent, CumulativeBurdenGroup>>> = {
  environmentalBurden: 'burden',
  safetyPressure: 'burden',
  housingPressure: 'burden',
  sensitivity: 'vulnerability',
  adaptiveCapacity: 'adaptiveGap',
  serviceAccess: 'adaptiveGap',
}

const ACCESS_THRESHOLD_KEYS: ReadonlySet<string> = new Set(SCORE_ACCESS_THRESHOLD_METRICS)
const BC_ENVIRO_SCREEN_KEYS: ReadonlySet<string> = new Set(BC_ENVIRO_SCREEN_METRICS.map((metric) => metric.key))

function slope(raises: 1 | -1): string {
  return raises === 1 ? 'higher raises the score' : 'lower raises the score'
}

export function equationTermEffect(
  aggregation: ScoreAggregationMethod,
  metric: Pick<ScoreMetricDefinition, 'key' | 'direction' | 'component' | 'indexModule' | 'valueBehavior'>,
  weight: number,
): TermEffect {
  const signed: 1 | -1 = weight < 0 ? -1 : 1
  switch (aggregation) {
    case 'additive':
    case 'geometric':
      return { counted: true, usesSign: true, usesWeight: true, raises: signed, summary: slope(signed) }
    case 'cumulativeBurden': {
      const signReason = 'Cumulative burden reads each metric’s own direction, not the sign.'
      if (!CUMULATIVE_BURDEN_GROUPS[metric.component]) {
        return {
          counted: false,
          usesSign: false,
          usesWeight: false,
          raises: null,
          summary: 'not part of cumulative burden: it is not a burden, sensitivity or access metric',
          signReason,
        }
      }
      const raises: 1 | -1 = metric.direction === 'higherIsWorse' ? 1 : -1
      return {
        counted: true,
        usesSign: false,
        usesWeight: true,
        raises,
        summary: `${slope(raises)} (set by the metric; the sign is not used)`,
        signReason,
      }
    }
    case 'accessThreshold': {
      const signReason = 'Access threshold counts hits at or above the threshold; the sign is not used.'
      if (!ACCESS_THRESHOLD_KEYS.has(metric.key)) {
        return {
          counted: false,
          usesSign: false,
          usesWeight: false,
          raises: null,
          summary: 'not an access metric, so the access threshold leaves it out',
          signReason,
        }
      }
      return {
        counted: true,
        usesSign: false,
        usesWeight: false,
        raises: 1,
        summary: 'counts as a hit when at or above the access threshold; weight and sign are not used',
        signReason,
      }
    }
    case 'modulePercentileRankedSum': {
      const signReason = 'The EJI-style ranked sum fixes each indicator’s direction; the sign is not used.'
      if (!metric.indexModule) {
        return {
          counted: false,
          usesSign: false,
          usesWeight: false,
          raises: null,
          summary: 'has no index module, so the ranked sum leaves it out',
          signReason,
        }
      }
      const raises: 1 | -1 = metric.valueBehavior === 'inverseContinuous' ? -1 : 1
      return {
        counted: true,
        usesSign: false,
        usesWeight: false,
        raises,
        summary: `${slope(raises)} (set by the metric); every metric counts the same, so weight and sign are not used`,
        signReason,
      }
    }
    case 'bcEnviroScreenProduct': {
      const signReason = 'BC EnviroScreen counts positive weights only.'
      if (!BC_ENVIRO_SCREEN_KEYS.has(metric.key) || weight <= 0) {
        return {
          counted: false,
          usesSign: false,
          usesWeight: false,
          raises: null,
          summary:
            weight <= 0 && BC_ENVIRO_SCREEN_KEYS.has(metric.key)
              ? 'a negative weight is left out of BC EnviroScreen'
              : 'not a BC EnviroScreen indicator, so it is left out',
          signReason,
        }
      }
      return {
        counted: true,
        usesSign: false,
        usesWeight: true,
        raises: 1,
        summary: 'higher percentile raises the score; only positive weights count',
        signReason,
      }
    }
    case 'healthyPlanPairwisePriority':
      return {
        counted: false,
        usesSign: false,
        usesWeight: false,
        raises: null,
        summary: 'the pairwise priority uses its own two metrics',
        signReason: 'The pairwise priority uses its own two metrics.',
      }
    case 'climateHealthCategories': {
      const category = CLIMATE_HEALTH_CATEGORY_BY_METRIC.get(metric.key)
      if (!category) {
        return {
          counted: false,
          usesSign: false,
          usesWeight: false,
          raises: null,
          summary: 'not a climate-health indicator, so the category-weighted index leaves it out',
        }
      }
      return {
        counted: true,
        usesSign: true,
        usesWeight: true,
        raises: signed,
        summary: `${slope(signed)}; weighted within ${CLIMATE_HEALTH_CATEGORY_LABELS[category].toLowerCase()}`,
      }
    }
  }
}
