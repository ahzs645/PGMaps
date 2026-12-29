import { areaMeasureMetricKey } from '@/lib/areaMeasures/areaMeasures'
import { AREA_MEASURE_SETS } from '@/lib/areaMeasures/sets'
import type { ScoreMetricDefinition, ScoreMetricKey } from '../types'

/*
 * Figures other PGMaps pages work out by area, as lab metrics. All of it is read from `AREA_MEASURE_SETS`,
 * so a page joins the labs by adding its set there and nothing here. See docs/area-measures.md.
 */

/** They switch on and off as one source, and each page has a heading of its own in the lists of metrics. */
export const AREA_MEASURE_LABEL = 'PGMaps pages'
export const AREA_MEASURE_DESCRIPTION = `Figures PGMaps works out by census area: ${AREA_MEASURE_SETS.map((set) => set.label).join(', ')}`

export type AreaMeasureCategory = `areaMeasure.${string}`
const categoryOf = (setId: string): AreaMeasureCategory => `areaMeasure.${setId}`
export const isAreaMeasureCategory = (category: string): category is AreaMeasureCategory =>
  category.startsWith('areaMeasure.')
export const AREA_MEASURE_CATEGORY_LABELS: Record<AreaMeasureCategory, string> = Object.fromEntries(
  AREA_MEASURE_SETS.map((set) => [categoryOf(set.id), set.label]),
)

export const AREA_MEASURE_METRICS: ScoreMetricDefinition[] = AREA_MEASURE_SETS.flatMap((set) =>
  set.measures.map((measure) => ({
    key: areaMeasureMetricKey(set.id, measure.key),
    label: measure.label,
    shortLabel: measure.shortLabel,
    description: measure.description,
    format: measure.format,
    ...(measure.cap !== undefined && { cap: measure.cap }),
    category: categoryOf(set.id),
    direction: measure.direction,
    component: 'serviceAccess',
    dataSourceLabel: set.source,
    spatialMethod: 'directBoundaryJoin',
    uncertainty: 'medium',
    caveat: set.caveat,
    directionLabel: measure.directionLabel,
    sourceUrl: set.page,
    freshnessLabel: set.freshness,
    comparisonBasis: 'Compared within the currently loaded boundary level',
    valueBehavior: measure.direction === 'higherIsWorse' ? 'continuous' : 'inverseContinuous',
    missingDataPolicy: 'excludeRegion',
    proxyLevel: 'proxy',
    boundarySources: [set.boundarySource],
    boundaryLevels: [...set.boundaryLevels],
    boundaryRequirementLabel: set.requirement,
  })),
)

export const AREA_MEASURE_METRIC_KEYS = AREA_MEASURE_METRICS.map((metric) => metric.key)

/** Measures made of others of their set, by metric key, for `METRIC_PARTS`. */
export const AREA_MEASURE_PARTS: Readonly<Partial<Record<ScoreMetricKey, ScoreMetricKey[]>>> = Object.fromEntries(
  AREA_MEASURE_SETS.flatMap((set) =>
    set.measures.flatMap(({ key, parts }) =>
      parts ? [[areaMeasureMetricKey(set.id, key), parts.map((part) => areaMeasureMetricKey(set.id, part))]] : [],
    ),
  ),
)
