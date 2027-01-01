import type { BoundarySource, RegionLevel } from '@/lib/studyArea/types'
import type { ScoreMetricDefinition } from '../types'

/**
 * Indices somebody else published, read as they were published: PGMaps joins each value to its own
 * boundary and never recomputes it. They map in the Density Lab, compare in the Correlation Lab and
 * can take a weight in the Index Lab like any metric, but only on the geography they came out on.
 */
export const PUBLISHED_INDEX_METRIC_PREFIX = 'publishedIndex.'
export const MHCCA_CVI_DATA_PATH = '/data/climate-vulnerability/inputs.json'
export const LAEP_DATA_PATH = '/data/bc/laep/regional-districts.json'

export type PublishedIndexRelease = 'mhccaCvi' | 'laep'

export interface PublishedIndexGeography {
  boundarySource: BoundarySource
  boundaryLevel: RegionLevel
  path: string
}

export const PUBLISHED_INDEX_GEOGRAPHY: Record<PublishedIndexRelease, PublishedIndexGeography> = {
  mhccaCvi: { boundarySource: 'postal', boundaryLevel: 'fsa', path: MHCCA_CVI_DATA_PATH },
  laep: { boundarySource: 'regionalDistrict', boundaryLevel: 'regionalDistrict', path: LAEP_DATA_PATH },
}

/** The release published on this study area, if there is one. */
export function publishedIndexReleaseFor(
  boundarySource: BoundarySource,
  boundaryLevel: RegionLevel,
): PublishedIndexRelease | null {
  for (const release of ['mhccaCvi', 'laep'] as const) {
    const geography = PUBLISHED_INDEX_GEOGRAPHY[release]
    if (geography.boundarySource === boundarySource && geography.boundaryLevel === boundaryLevel) return release
  }
  return null
}

interface PublishedIndexSeed {
  /** The metric's own key, after the prefix. */
  key: string
  release: PublishedIndexRelease
  /** The value's name in the release: a `scores` entry of a CVI row, or an LAEP record's field. */
  field: string
  label: string
  shortLabel: string
  description: string
  format: ScoreMetricDefinition['format']
  direction: ScoreMetricDefinition['direction']
  directionLabel: string
  component: ScoreMetricDefinition['component']
  caveat: string
}

const CVI_CAVEAT =
  "The dashboard's published score, read back from its pages and not recomputed. It is a principal-component score with no unit: compare areas, not amounts."
const LAEP_CAVEAT = 'A model of the 2020 income year, not current conditions.'

const SEEDS: readonly PublishedIndexSeed[] = [
  {
    key: 'cviObserved',
    release: 'mhccaCvi',
    field: 'observedCvi',
    label: 'MHCCA Climate Vulnerability Index (observed)',
    shortLabel: 'CVI observed',
    description: 'Published climate vulnerability score by forward sortation area. Higher means more vulnerable.',
    format: 'count',
    direction: 'higherIsWorse',
    directionLabel: 'higher means more vulnerable',
    component: 'environmentalBurden',
    caveat: CVI_CAVEAT,
  },
  {
    key: 'cviProjected',
    release: 'mhccaCvi',
    field: 'projectedCvi',
    label: 'MHCCA Climate Vulnerability Index (projected)',
    shortLabel: 'CVI projected',
    description:
      'Published climate vulnerability score with projected climate, by forward sortation area. Higher means more vulnerable.',
    format: 'count',
    direction: 'higherIsWorse',
    directionLabel: 'higher means more vulnerable',
    component: 'environmentalBurden',
    caveat: CVI_CAVEAT,
  },
  {
    key: 'forestVulnerability',
    release: 'laep',
    field: 'vulnerability_2020',
    label: 'Forest Vulnerability Index (LAEP)',
    shortLabel: 'Forest vulnerability',
    description:
      'BC Local Area Economic Profiles 2020: reliance on forestry income weighed against economic diversity, 0 to 100. Higher means more vulnerable.',
    format: 'count',
    direction: 'higherIsWorse',
    directionLabel: 'higher means more vulnerable',
    component: 'adaptiveCapacity',
    caveat: `${LAEP_CAVEAT} Relative to the other regional districts of the same year.`,
  },
  {
    key: 'forestDependency',
    release: 'laep',
    field: 'forestry_dependency_2020',
    label: 'Forestry Income Dependency (LAEP)',
    shortLabel: 'Forestry income',
    description: 'BC Local Area Economic Profiles 2020: share of basic income that comes from forestry.',
    format: 'rawPercent',
    direction: 'higherIsWorse',
    directionLabel: 'higher means more reliant',
    component: 'adaptiveCapacity',
    caveat: LAEP_CAVEAT,
  },
  {
    key: 'economicDiversity',
    release: 'laep',
    field: 'diversity_2020',
    label: 'Economic Diversity Index (LAEP)',
    shortLabel: 'Economic diversity',
    description:
      'BC Local Area Economic Profiles 2020: how evenly income spreads over sources, 0 to 100. Higher means more diverse.',
    format: 'count',
    direction: 'higherIsBetter',
    directionLabel: 'higher means more diverse',
    component: 'adaptiveCapacity',
    caveat: LAEP_CAVEAT,
  },
]

const RELEASE_DETAILS: Record<
  PublishedIndexRelease,
  { source: string; sourceUrl: string; freshness: string; basis: string; requirement: string }
> = {
  mhccaCvi: {
    source: 'MHCCA Climate Vulnerability Index dashboard',
    sourceUrl: 'https://alexihu.shinyapps.io/ClimateVulnerability/',
    freshness: 'Dashboard read December 2026',
    basis: 'BC forward sortation areas',
    requirement: 'Published only for forward sortation areas (Postal areas).',
  },
  laep: {
    source: 'BC Stats Local Area Economic Profiles, 2025 release',
    sourceUrl: 'https://catalogue.data.gov.bc.ca/dataset/local-area-economic-profiles-dataset',
    freshness: '2020 income year',
    basis: 'BC regional districts in the same year',
    requirement: 'Published only for regional districts.',
  },
}

/** Metric key and release field of every value a release carries. */
export function publishedIndexFields(release: PublishedIndexRelease): Array<{ metric: string; field: string }> {
  return SEEDS.filter((seed) => seed.release === release).map((seed) => ({
    metric: `${PUBLISHED_INDEX_METRIC_PREFIX}${seed.key}`,
    field: seed.field,
  }))
}

export const PUBLISHED_INDEX_METRICS: ScoreMetricDefinition[] = SEEDS.map((seed) => {
  const details = RELEASE_DETAILS[seed.release]
  const geography = PUBLISHED_INDEX_GEOGRAPHY[seed.release]
  return {
    key: `${PUBLISHED_INDEX_METRIC_PREFIX}${seed.key}`,
    label: seed.label,
    shortLabel: seed.shortLabel,
    description: seed.description,
    format: seed.format,
    category: 'publishedIndex',
    direction: seed.direction,
    component: seed.component,
    dataSourceLabel: details.source,
    spatialMethod: 'directBoundaryJoin',
    uncertainty: 'medium',
    caveat: seed.caveat,
    directionLabel: seed.directionLabel,
    sourceUrl: details.sourceUrl,
    freshnessLabel: details.freshness,
    comparisonBasis: details.basis,
    valueBehavior: seed.direction === 'higherIsWorse' ? 'continuous' : 'inverseContinuous',
    missingDataPolicy: 'excludeRegion',
    proxyLevel: 'official',
    boundarySources: [geography.boundarySource],
    boundaryLevels: [geography.boundaryLevel],
    boundaryRequirementLabel: details.requirement,
  }
})

export const PUBLISHED_INDEX_METRIC_KEYS = PUBLISHED_INDEX_METRICS.map((metric) => metric.key)
