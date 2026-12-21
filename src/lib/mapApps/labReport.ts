import { equationTermEffect } from '../../maps/scorebuilder/lib/termEffect'
import type {
  ScoredBoundaryRegion,
  ScoreMetricDefinition,
  ScoreMethodSettings,
  ScoreMetricWeightMap,
} from '../../maps/scorebuilder/types'
import type { ScoreSpread } from '../../maps/scorebuilder/lib/scoreSummaries'

export function formatNormalizationMethod(method: ScoreMethodSettings['normalization']): string {
  if (method === 'percentile') return 'percentile rank'
  if (method === 'winsorizedMinMax') return 'winsorized min-max'
  if (method === 'zScore') return 'z-score'
  return 'min-max'
}

export function formatAggregationMethod(method: ScoreMethodSettings['aggregation']): string {
  if (method === 'bcEnviroScreenProduct') return 'BC EnviroScreen percentile product'
  if (method === 'healthyPlanPairwisePriority') return 'HealthyPlan-style pairwise priority'
  if (method === 'modulePercentileRankedSum') return 'EJI-style module ranked sum'
  if (method === 'accessThreshold') return 'access threshold'
  if (method === 'climateHealthCategories') return 'climate-health category-weighted'
  if (method === 'cumulativeBurden') return 'cumulative burden'
  if (method === 'geometric') return 'geometric mean'
  return 'weighted average'
}

/** Export only the measured factors in the model; HealthyPlan identifies
 * its two measures directly rather than assigning them a weight. */
export function indexExportMetrics(
  metrics: ScoreMetricDefinition[],
  settings: ScoreMethodSettings,
  weights: ScoreMetricWeightMap,
) {
  const { demographicMetric, environmentMetric } = settings.healthyPlanPriority
  const healthyPlan = settings.aggregation === 'healthyPlanPairwisePriority'
  return metrics.filter(
    (metric) =>
      !!weights[metric.key] || (healthyPlan && (metric.key === demographicMetric || metric.key === environmentMetric)),
  )
}

export function scoreEquation(
  activeMetricDefinitions: ScoreMetricDefinition[],
  methodSettings: ScoreMethodSettings,
  weights: ScoreMetricWeightMap,
) {
  if (methodSettings.aggregation === 'healthyPlanPairwisePriority') {
    const demographicMetric = activeMetricDefinitions.find(
      (metric) => metric.key === methodSettings.healthyPlanPriority.demographicMetric,
    )
    const environmentMetric = activeMetricDefinitions.find(
      (metric) => metric.key === methodSettings.healthyPlanPriority.environmentMetric,
    )
    return `priority_score = ${demographicMetric?.shortLabel ?? 'vulnerability'} decile - ${environmentMetric?.shortLabel ?? 'environment'} decile where vulnerability decile > 5 and environment benefit decile < 6`
  }
  const activeTerms = activeMetricDefinitions.filter((metric) => !!weights[metric.key])
  if (!activeTerms.length) return 'No active terms. Move any weight above or below zero.'
  if (methodSettings.aggregation === 'modulePercentileRankedSum') {
    const moduleNames = Array.from(new Set(activeTerms.map((metric) => metric.indexModule || 'localContext')))
    return `score = percentile_rank(sum(module ranks: ${moduleNames.join(' + ')}))`
  }
  if (methodSettings.aggregation === 'bcEnviroScreenProduct') {
    return methodSettings.bcEnviroScreenFormula.mode === 'custom'
      ? `score = clamp(${methodSettings.bcEnviroScreenFormula.expression}, 0, 100)`
      : 'score = max-scaled landscape burden × max-scaled population characteristics'
  }
  if (methodSettings.aggregation === 'accessThreshold') {
    return `score = access hits >= ${(methodSettings.accessThreshold.minimumAccess * 100).toFixed(0)}%, target ${methodSettings.accessThreshold.minimumHits}`
  }
  if (methodSettings.aggregation === 'cumulativeBurden') {
    const groups = { burden: [] as string[], vulnerability: [] as string[], 'adaptive gap': [] as string[] }
    const left: string[] = []
    for (const metric of activeTerms) {
      const effect = equationTermEffect('cumulativeBurden', metric, weights[metric.key])
      if (!effect.counted) {
        left.push(metric.shortLabel)
        continue
      }
      const term = `${Math.abs(weights[metric.key])}×${effect.raises === -1 ? 'low ' : ''}${metric.shortLabel}`
      if (metric.component === 'sensitivity') groups.vulnerability.push(term)
      else if (metric.component === 'adaptiveCapacity' || metric.component === 'serviceAccess')
        groups['adaptive gap'].push(term)
      else groups.burden.push(term)
    }
    const parts = Object.entries(groups).map(
      ([name, terms]) => `${name} = weighted average(${terms.length ? terms.join(' + ') : 'none'})`,
    )
    return `score = √(burden × max(vulnerability, adaptive gap)); ${parts.join('; ')}${
      left.length ? `; not used: ${left.join(', ')}` : ''
    }; each metric's own direction applies, not its sign`
  }
  if (methodSettings.aggregation === 'geometric') {
    const total = activeTerms.reduce((sum, metric) => sum + Math.abs(weights[metric.key]), 0)
    const factors = activeTerms.map((metric) => {
      const weight = weights[metric.key]
      const exponent = total > 0 ? (Math.abs(weight) / total).toFixed(2) : '0'
      return weight < 0 ? `(1 − ${metric.shortLabel})^${exponent}` : `${metric.shortLabel}^${exponent}`
    })
    return `score = weighted geometric mean(${factors.join(' × ')})`
  }
  const terms = activeTerms.map((metric) => {
    const weight = weights[metric.key]
    return weight < 0 ? `${Math.abs(weight)}×low ${metric.shortLabel}` : `${weight}×${metric.shortLabel}`
  })
  return `score = weighted average(${terms.join(' + ')})`
}

export function indexReport(
  methodSettings: ScoreMethodSettings,
  activeMetricCount: number,
  scoreSpread: ScoreSpread,
  scoredRegions: ScoredBoundaryRegion[],
  date = new Date().toISOString().slice(0, 10),
) {
  const rows = scoredRegions.slice(0, 30)
  const columns: Array<{ label: string; width: number; value: (region: ScoredBoundaryRegion) => string }> = [
    { label: 'Rank', width: 14, value: (region) => `#${region.rank}` },
    { label: 'Region', width: 74, value: (region) => region.region.name },
    { label: 'Code', width: 26, value: ({ region }) => region.code ?? region.id.split(':').at(-1)! },
    { label: 'Score', width: 18, value: (region) => region.score.toFixed(1) },
    {
      label: 'Score interval',
      width: 30,
      value: (region) => `${region.scoreInterval[0].toFixed(1)}–${region.scoreInterval[1].toFixed(1)}`,
    },
    { label: 'Confidence', width: 20, value: (region) => region.rankConfidence },
  ]

  const method = [
    'Normalization · ' + formatNormalizationMethod(methodSettings.normalization),
    'Aggregation · ' + formatAggregationMethod(methodSettings.aggregation),
    'Missing data · ' + methodSettings.missingData,
    'Active metrics · ' + activeMetricCount,
    'Score spread · ' +
      scoreSpread.min.toFixed(1) +
      ' – ' +
      scoreSpread.max.toFixed(1) +
      ' (average ' +
      scoreSpread.average.toFixed(1) +
      ')',
  ].join('\n')
  return {
    stamp: 'PGMaps Index Lab report · ' + date,
    method,
    columns,
    rows,
    rankingTitle: 'Top ' + rows.length + ' regions',
    footer:
      'Generated by the PGMaps Index Lab. Scores are exploratory composites of public datasets. Review the methodology and data caveats before policy use.',
  }
}
