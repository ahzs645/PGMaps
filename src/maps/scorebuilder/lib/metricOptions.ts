import type { BoundarySource, RegionLevel } from '@/lib/studyArea/types'
import { SCORE_METRICS_BY_CATEGORY } from '../constants'
import { METRIC_CATEGORY_LABELS, type ScoreMetricKey } from '../types'
import { isMetricAvailableOnBoundary } from './metrics'

export interface MetricOption {
  value: ScoreMetricKey
  label: string
  disabled?: boolean
  title?: string
}

/**
 * Every metric, by topic, for the Density and Correlation pickers. One the study area has no values
 * for stays in the list, switched off, with where it does have them.
 */
export function metricPickerOptions(boundarySource: BoundarySource, regionLevel: RegionLevel): MetricOption[] {
  return Object.entries(SCORE_METRICS_BY_CATEGORY)
    .flatMap(([category, metrics]) => {
      const categoryLabel = METRIC_CATEGORY_LABELS[category as keyof typeof METRIC_CATEGORY_LABELS] ?? category
      return metrics.map((metric) => {
        const available = isMetricAvailableOnBoundary(metric, boundarySource, regionLevel)
        return {
          value: metric.key,
          label: `${categoryLabel} - ${metric.label}`,
          disabled: !available,
          title: available ? undefined : metric.boundaryRequirementLabel,
        }
      })
    })
    .sort((a, b) => a.label.localeCompare(b.label))
}
