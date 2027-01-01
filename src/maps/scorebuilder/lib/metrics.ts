import { isAreaMeasureCategory } from '../constants/areaMeasureMetrics'
import type { BoundarySource } from '@/lib/studyArea/types'
import type { RegionLevel } from '@/maps/airquality/types'
import { SCORE_METRICS, additionalMetricSources } from '../constants'
import { SCORE_DATA_SOURCES } from '../types'
import type {
  RegionDataCounts,
  ScoreDataSource,
  ScoreMetricDefinition,
  ScoreMetricKey,
  ScoreMetricWeightMap,
} from '../types'
import { DEFAULT_LOCALE, formatCompactCurrency, formatCurrency } from '@/lib/format'

export function metricToDataSource(category: string): ScoreDataSource | null {
  if (category === 'airQuality') return 'airQuality'
  if (category === 'parksRec') return 'parks'
  if (category === 'heatShade') return 'heatShade'
  if (category === 'foodSafety') return 'restaurants'
  if (category === 'demographics') return 'census'
  if (category === 'property') return 'bcAssessment'
  if (category === 'safety') return 'crime'
  if (category === 'transit') return 'transit'
  if (category === 'walkability') return 'walkability'
  if (category === 'deprivation') return 'deprivation'
  if (category === 'healthyPlanPg') return 'healthyPlanPg'
  if (category === 'bcEnviroScreen') return 'bcEnviroScreen'
  if (category === 'climateHealth') return 'climateHealth'
  if (category === 'publishedIndex') return 'publishedIndex'
  if (isAreaMeasureCategory(category)) return 'areaMeasure'
  if (category === 'custom') return null
  return null
}

/**
 * What is wrong with a weighted metric right now. `boundary` and `sourceOff` contribute nothing:
 * the first needs a different study area, the second is recoverable in one click. `partOff`
 * contributes, but a dataset it is partly worked out from is off, so its values are not what its
 * name says; also recoverable in one click.
 */
export type MetricUnavailableReason = 'sourceOff' | 'partOff' | 'boundary'

export interface MetricAvailability {
  reason: MetricUnavailableReason
  /** The data source to switch on — set for `sourceOff` and `partOff`. */
  source?: ScoreDataSource
  message: string
}

export function isMetricAvailableOnBoundary(
  metric: ScoreMetricDefinition,
  boundarySource: BoundarySource,
  regionLevel?: RegionLevel,
): boolean {
  if (metric.boundarySources && !metric.boundarySources.includes(boundarySource)) return false
  return !regionLevel || !metric.boundaryLevels || metric.boundaryLevels.includes(regionLevel)
}

/**
 * Returns why a metric cannot contribute in full, or null when it is fine. Boundary
 * mismatches are reported first because no data-source toggle can fix them.
 */
export function getMetricUnavailability(
  metric: ScoreMetricDefinition,
  enabledDataSources: Iterable<ScoreDataSource>,
  boundarySource: BoundarySource,
  regionLevel?: RegionLevel,
): MetricAvailability | null {
  if (!isMetricAvailableOnBoundary(metric, boundarySource, regionLevel)) {
    return {
      reason: 'boundary',
      message: metric.boundaryRequirementLabel ?? 'Not populated on the current study area.',
    }
  }
  const source = metricToDataSource(metric.category)
  if (!source) return null
  const enabled = enabledDataSources instanceof Set ? enabledDataSources : new Set(enabledDataSources)
  if (!enabled.has(source))
    return {
      reason: 'sourceOff',
      source,
      message: 'Its data source is switched off, so it contributes nothing.',
    }
  const part = additionalMetricSources(metric.key).find((dependency) => !enabled.has(dependency))
  if (!part) return null
  const label = SCORE_DATA_SOURCES.find((entry) => entry.id === part)?.label ?? part
  return {
    reason: 'partOff',
    source: part,
    message: `is worked out partly from ${label}, which is switched off, so its values are wrong.`,
  }
}

/**
 * Weighted metrics that are dead weight in the equation, or missing a part. The map is
 * keyed by metric so callers can annotate individual terms rather than showing
 * one aggregate warning.
 */
export function getUnavailableWeightedMetrics(
  metrics: ScoreMetricDefinition[],
  weights: ScoreMetricWeightMap,
  enabledDataSources: ScoreDataSource[],
  boundarySource: BoundarySource,
  regionLevel?: RegionLevel,
): Map<ScoreMetricKey, MetricAvailability> {
  const enabled = new Set(enabledDataSources)
  const result = new Map<ScoreMetricKey, MetricAvailability>()
  metrics.forEach((metric) => {
    if ((weights[metric.key] ?? 0) === 0) return
    const unavailable = getMetricUnavailability(metric, enabled, boundarySource, regionLevel)
    if (unavailable) result.set(metric.key, unavailable)
  })
  return result
}

/**
 * Metric key to backing data source. Built once: `metricHasCoverage` runs on the
 * order of (metrics x regions x scoring passes), and a linear scan of the metric
 * list per call dominated the scoring cost.
 */
const DATA_SOURCE_BY_METRIC_KEY: ReadonlyMap<ScoreMetricKey, ScoreDataSource | null> = new Map(
  SCORE_METRICS.map((metric) => [metric.key, metricToDataSource(metric.category)] as const),
)

const ACTIVE_MONITOR_STATUSES = new Set(['active', 'on', 'yes', 'online', 'operating'])
const INACTIVE_MONITOR_STATUSES = new Set(['inactive', 'off', 'no', 'offline', 'planned', 'decommissioned', 'closed'])

/**
 * Sensor feeds disagree on how they report status (`ON`, `yes`, `active`, `inactive`,
 * `planned`), and the PurpleAir snapshot reports none. Null means unknown, which must
 * not count against a region's active share.
 */
export function monitorIsActive(status: string | null | undefined): boolean | null {
  const normalized = (status ?? '').trim().toLowerCase()
  if (ACTIVE_MONITOR_STATUSES.has(normalized)) return true
  if (INACTIVE_MONITOR_STATUSES.has(normalized)) return false
  return null
}

export function metricHasCoverage(metric: ScoreMetricKey, counts: RegionDataCounts): boolean {
  // Food risk averages rated facilities only; restaurants with no rating measure nothing.
  if (metric === 'foodRiskScore') return counts.restaurantRatedCount > 0
  const source = DATA_SOURCE_BY_METRIC_KEY.get(metric) ?? null
  if (source === 'airQuality') return counts.monitorCount > 0
  if (source === 'parks') return counts.parkCount + counts.trailCount + counts.amenityCount > 0
  if (source === 'heatShade')
    return (
      counts.treeCount +
        counts.matureTreeCount +
        counts.forestAreaSqKm +
        counts.coolingFacilityCount +
        counts.responseFacilityCount >
      0
    )
  if (source === 'restaurants') return counts.restaurantCount > 0
  if (source === 'census') return counts.populationSum > 0
  if (source === 'bcAssessment') return counts.parcelCount > 0
  if (source === 'crime') return counts.crimeCount > 0
  if (source === 'transit') return counts.transitStopCount > 0
  if (source === 'walkability')
    return (
      counts.sidewalkLengthKm +
        counts.walkwayLengthKm +
        counts.walkabilityIntersectionCount +
        counts.walkabilityCrossingCount +
        counts.childcareCount +
        counts.walkabilityPoiCount +
        counts.class3CrosswalkCount +
        counts.pedestrianCrashCount >
      0
    )
  if (source === 'deprivation') return counts.cimdJoinedCount > 0
  if (source === 'healthyPlanPg')
    return (
      counts.healthyFoodOutletAccessCount +
        counts.retailServiceAccessCount +
        counts.educationFacilityAccessCount +
        counts.geocodedBusinessCount >
      0
    )
  if (source === 'bcEnviroScreen') return counts.bcEnviroScreenJoinedCount > 0
  if (source === 'climateHealth') return counts.climateHealthJoinedCount > 0
  if (source === 'publishedIndex') return counts.publishedIndexJoinedCount > 0
  // Each on its own: a region can have one page's figures and not another's.
  if (source === 'areaMeasure') return counts.areaMeasures?.[metric] != null
  return true
}

export function getMetricLabel(key: ScoreMetricKey): string {
  return SCORE_METRICS.find((metric) => metric.key === key)?.label || key
}

export function getMetricDescription(key: ScoreMetricKey): string {
  return SCORE_METRICS.find((metric) => metric.key === key)?.description || ''
}

export function getMetricFormat(key: ScoreMetricKey): string {
  return SCORE_METRICS.find((metric) => metric.key === key)?.format || 'count'
}

export const SPARSE_DENSITY_METRICS: ReadonlySet<ScoreMetricKey> = new Set([
  'overallDensity',
  'lowCostDensity',
  'referenceDensity',
])

function formatDensityNumber(value: number): string {
  const size = Math.abs(value)
  if (size > 0 && size < 1) return value.toLocaleString(DEFAULT_LOCALE, { maximumSignificantDigits: 2 })
  return value.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: size >= 100 ? 0 : 1 })
}

/** Pass the active definition for a user recipe. Its key is intentionally absent from the built-in registry. */
export function formatMetricValue(
  input: ScoreMetricKey | Pick<ScoreMetricDefinition, 'key' | 'format' | 'cap'>,
  value: number,
  compact = false,
): string {
  const metric = typeof input === 'string' ? input : input.key
  const { format = 'count', cap }: Partial<ScoreMetricDefinition> =
    typeof input === 'string' ? (SCORE_METRICS.find((entry) => entry.key === input) ?? {}) : input

  if (!Number.isFinite(value)) return 'No data'
  if (metric === 'foodRiskScore') {
    const riskScore = value * 100
    return compact ? `${riskScore.toFixed(0)}/100 risk` : `${riskScore.toFixed(1)} / 100 risk index`
  }
  if (metric === 'crimePerCapita') {
    const perThousand = value * 1_000
    return compact
      ? `${perThousand.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 1 })}/1k residents`
      : `${perThousand.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 2 })} incidents / 1,000 residents`
  }
  if (format === 'density') {
    // Sensors are sparse enough that a per-km² figure would be all leading zeros.
    const perThousand = SPARSE_DENSITY_METRICS.has(metric)
    const scaled = perThousand ? value * 1_000 : value
    const unit = perThousand ? '1,000 km²' : 'km²'
    return `${formatDensityNumber(scaled)}${compact ? '/' : ' / '}${unit}`
  }
  if (format === 'ratio' || format === 'percent') return `${(value * 100).toFixed(1)}%`
  if (format === 'rawPercent') return `${value.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 2 })}%`
  if (format === 'currency') return compact ? formatCompactCurrency(value) : formatCurrency(value)
  if (format === 'minutes')
    return `${value.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 0 })}${cap !== undefined && value >= cap ? '+' : ''} min`
  if (format === 'years') return `${value.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 1 })} yrs`
  if (Number.isInteger(value)) return value.toLocaleString(DEFAULT_LOCALE)
  return value.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 2 })
}

export function formatRegionCount(count: number): string {
  return `${count.toLocaleString(DEFAULT_LOCALE)} region${count === 1 ? '' : 's'}`
}

/**
 * The month of the newest observation, for example "Oct 2025". Compared as dates: the
 * feeds mix formats and some send the literal string "None", which sorts above any date.
 */
export function latestObservationMonth(dates: Array<string | null | undefined>): string | null {
  let latest = Number.NEGATIVE_INFINITY
  for (const date of dates) {
    const time = date ? new Date(date.replace(' ', 'T')).getTime() : Number.NaN
    if (Number.isFinite(time) && time > latest) latest = time
  }
  if (!Number.isFinite(latest)) return null
  return new Date(latest).toLocaleDateString(DEFAULT_LOCALE, { month: 'short', year: 'numeric' })
}

export function formatScore(value: number): string {
  return value.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 1 })
}
