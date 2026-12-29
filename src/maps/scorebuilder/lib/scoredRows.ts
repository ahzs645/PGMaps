import { toCsv } from '@pgmaps/geo-toolkit/export'
import type { ScoredBoundaryRegion, ScoreMetricDefinition, ScoreMethodSettings } from '../types'
import type { RegionMetricRow } from './scoring'
import { CLUSTER_LABELS, type ClusterExportColumns } from './spatialPatternView'

/** Blank rather than `NaN`: a metric with no value for a region is missing, not a number. */
function metricCell(value: number): number | string {
  return Number.isFinite(value) ? Number(value.toFixed(4)) : ''
}

export interface RegionExportOptions {
  /** Only the metrics the view is showing; every other column would be zeros from switched-off sources. */
  metrics: ScoreMetricDefinition[]
  aggregation: ScoreMethodSettings['aggregation']
  /** The Density and Correlation labs export their lens metrics, not a score they do not show. */
  includeScores: boolean
  filenameStem: string
  /** Date of captured inputs, when known. Keep it on the collection so the
   * exported feature columns still match the active metrics exactly. */
  inputSnapshot?: string
  /** Local Moran clusters, carried only while the map shows them. */
  clusters?: ClusterExportColumns | null
}

// Density and Correlation can export the existing input rows without first
// computing an unrelated index. Ranked columns still require scored rows.
type RegionTable =
  | [regions: ScoredBoundaryRegion[], options: RegionExportOptions]
  | [regions: RegionMetricRow[], options: RegionExportOptions & { includeScores: false }]

function scored(row: RegionMetricRow): row is ScoredBoundaryRegion {
  return 'rank' in row
}

function clusterColumnNames(clusters: ClusterExportColumns): string[] {
  return [
    `Cluster of ${clusters.variableLabel} (PGMaps local Moran)`,
    `Local Moran I of ${clusters.variableLabel}`,
    `Local Moran pseudo p of ${clusters.variableLabel}`,
  ]
}

function clusterCells(clusters: ClusterExportColumns, region: RegionMetricRow): Array<string | number> {
  const entry = clusters.values.get(region.region.id)
  if (!entry) return [CLUSTER_LABELS.none, '', '']
  return [CLUSTER_LABELS[entry.cluster], entry.localI === null ? '' : metricCell(entry.localI), entry.p ?? '']
}

export function scoredRegionsCsv(...[regions, options]: RegionTable): string {
  const clusters = options.clusters ?? null
  const metricColumns = [
    ...options.metrics.map((metric) => metric.label),
    ...(clusters ? clusterColumnNames(clusters) : []),
  ]
  const metricCells = (region: RegionMetricRow) => [
    ...options.metrics.map((metric) => metricCell(region.metrics[metric.key])),
    ...(clusters ? clusterCells(clusters, region) : []),
  ]
  const identity = (region: RegionMetricRow) => [
    region.region.name,
    region.region.code ?? region.region.id.split(':').at(-1),
    Number.isFinite(region.region.areaKm2) ? Number(region.region.areaKm2.toFixed(1)) : '',
  ]
  const identityColumns = ['Name', 'Code', 'Area (km²)']

  if (!options.includeScores || !regions.every(scored)) {
    return toCsv(
      [...identityColumns, ...metricColumns],
      regions.map((region) => [...identity(region), ...metricCells(region)]),
    )
  }

  const withHealthyPlan = regions.some((region) => region.healthyPlanPriority)
  const withModules = regions.some((region) => region.moduleScores?.length)
  const header = [
    'Rank',
    'Rank confidence',
    'Rank interval',
    'Score',
    'Score interval',
    'Score method',
    'Comparison universe',
    ...(withHealthyPlan
      ? [
          'HealthyPlan demographic metric',
          'HealthyPlan environment metric',
          'HealthyPlan demographic decile',
          'HealthyPlan environment decile',
          'HealthyPlan priority score',
          'HealthyPlan priority',
        ]
      : []),
    ...(withModules ? ['Module scores'] : []),
    'Missing data flags',
    ...identityColumns,
    ...metricColumns,
  ]
  const rows = regions.map((region) => [
    region.rank,
    region.rankConfidence,
    `${region.rankInterval[0]}-${region.rankInterval[1]}`,
    Number(region.score.toFixed(1)),
    `${region.scoreInterval[0].toFixed(1)}-${region.scoreInterval[1].toFixed(1)}`,
    region.scoreMethodLabel || options.aggregation,
    region.comparisonUniverseLabel,
    ...(withHealthyPlan
      ? [
          region.healthyPlanPriority?.demographicMetric ?? '',
          region.healthyPlanPriority?.environmentMetric ?? '',
          region.healthyPlanPriority?.demographicRank ?? '',
          region.healthyPlanPriority?.environmentRank ?? '',
          region.healthyPlanPriority?.priorityScore ?? '',
          region.healthyPlanPriority ? (region.healthyPlanPriority.equityPriority ? 'yes' : 'no') : '',
        ]
      : []),
    ...(withModules
      ? [(region.moduleScores || []).map((module) => `${module.label}:${(module.rank * 100).toFixed(1)}`).join('; ')]
      : []),
    (region.missingDataFlags || []).join('; '),
    ...identity(region),
    ...metricCells(region),
  ])
  return toCsv(header, rows)
}

function clusterProperties(clusters: ClusterExportColumns, region: RegionMetricRow) {
  const entry = clusters.values.get(region.region.id)
  return {
    clusterVariable: clusters.variableLabel,
    cluster: entry?.cluster ?? 'none',
    clusterLabel: CLUSTER_LABELS[entry?.cluster ?? 'none'],
    localMoranI: entry?.localI ?? null,
    localMoranP: entry?.p ?? null,
    clusterSource: 'PGMaps-derived local Moran (queen contiguity, 999 permutations)',
  }
}

export function regionGeoJson(...[regions, options]: RegionTable): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    ...(options.inputSnapshot && { inputSnapshot: options.inputSnapshot }),
    features: regions.map((region) => ({
      type: 'Feature',
      geometry: region.region.feature.geometry,
      properties: {
        name: region.region.name,
        code: region.region.code ?? region.region.id.split(':').at(-1),
        areaKm2: region.region.areaKm2,
        ...(options.includeScores && scored(region)
          ? {
              rank: region.rank,
              score: region.score,
              scoreMethod: region.scoreMethodLabel || options.aggregation,
              healthyPlanPriority: region.healthyPlanPriority,
              moduleScores: region.moduleScores,
              domainScores: region.domainScores,
              bcEnviroScreen: region.bcEnviroScreen,
              missingDataFlags: region.missingDataFlags,
              rankConfidence: region.rankConfidence,
              rankInterval: region.rankInterval,
              scoreInterval: region.scoreInterval,
              comparisonUniverse: region.comparisonUniverseLabel,
              equityAudit: region.equityAudit,
            }
          : {}),
        ...Object.fromEntries(
          options.metrics.map((metric) => {
            const value = region.metrics[metric.key]
            return [metric.key, Number.isFinite(value) ? value : null]
          }),
        ),
        ...(options.clusters ? clusterProperties(options.clusters, region) : {}),
      },
    })),
  }
}
