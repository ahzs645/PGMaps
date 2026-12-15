import type { ScoreMetricDefinition, ScoreMetricKey, ScoreMetricWeightMap } from '../types'

/**
 * The climate-health vulnerability indicators: a PGMaps reconstruction, with public data, of the
 * indicators in "Mapping spatial patterns in vulnerability to climate change-related health hazards"
 * (Vancouver Coastal Health, Fraser Health and UBC, 2020), for every BC dissemination area. Built by
 * bcdatamapper's `datascrapers/health/climate-health-vulnerability`; synced to `CLIMATE_HEALTH_DATA_PATH`.
 */
export const CLIMATE_HEALTH_METRIC_PREFIX = 'climateHealth.'
export const CLIMATE_HEALTH_DATA_PATH = '/data/climate-health/climate-health-vulnerability-da.json'

/** The report's three categories: what the hazard is, who it harms most, and who can cope with it least. */
export type ClimateHealthCategory = 'exposure' | 'sensitivity' | 'adaptiveCapacity'
export const CLIMATE_HEALTH_CATEGORIES: ClimateHealthCategory[] = ['exposure', 'sensitivity', 'adaptiveCapacity']
export const CLIMATE_HEALTH_CATEGORY_LABELS: Record<ClimateHealthCategory, string> = {
  exposure: 'Exposure',
  sensitivity: 'Sensitivity',
  adaptiveCapacity: 'Adaptive capacity',
}

/** The groups of dissemination areas an index is scored within: z-scores and ranks are relative to the group. */
export type ClimateHealthRegion = 'vchFh' | 'princeGeorge' | 'northern' | 'bc'
export const CLIMATE_HEALTH_REGIONS: Array<{ id: ClimateHealthRegion; label: string; description: string }> = [
  {
    id: 'vchFh',
    label: 'Vancouver Coastal + Fraser Health',
    description: "The report's study area: the two health authorities' dissemination areas.",
  },
  { id: 'princeGeorge', label: 'Prince George CMA', description: 'Dissemination areas of the Prince George CMA.' },
  { id: 'northern', label: 'Northern Health', description: "Northern Health's dissemination areas." },
  { id: 'bc', label: 'All of BC', description: 'Every BC dissemination area.' },
]

type IndicatorSeed = {
  key: string
  label: string
  category: ClimateHealthCategory
  format: ScoreMetricDefinition['format']
  source: string
  caveat?: string
}

const CENSUS = 'Statistics Canada 2021 Census profile'
const CANUE = 'CANUE'
const MHCCA = 'BC MHCCA chronic disease rates by FSA'

const SEEDS: IndicatorSeed[] = [
  // Exposure
  { key: 'tmaxMean', label: 'Mean daily maximum temperature', category: 'exposure', format: 'count', source: CANUE },
  { key: 'daysOver25', label: 'Days over 25 °C', category: 'exposure', format: 'count', source: CANUE },
  {
    key: 'floodExposure',
    label: 'Residents in a floodplain or on low-lying land',
    category: 'exposure',
    format: 'rawPercent',
    source: 'BC floodplains and Copernicus GLO-30 DEM',
    caveat:
      "The larger of the share in a designated floodplain and the share on land 5 m or less above sea level. The report used the City of Vancouver's and Fraser Basin Council's 2100 flood scenarios.",
  },
  {
    key: 'floodplainShare',
    label: 'Residents in a designated floodplain',
    category: 'exposure',
    format: 'rawPercent',
    source: 'Mapped Floodplains in BC (Historical)',
    caveat: 'The historical layer leaves out most of the dyked Fraser delta (Richmond, Delta).',
  },
  {
    key: 'lowLying5m',
    label: 'Residents on land 5 m or less above sea level',
    category: 'exposure',
    format: 'rawPercent',
    source: 'Copernicus GLO-30 DEM',
  },
  {
    key: 'smokeReport',
    label: 'Wildfire smoke PM2.5, report years',
    category: 'exposure',
    format: 'count',
    source: CANUE,
    caveat:
      'Mean summer smoke PM2.5 (CanOSSEM) for 2010, 2014, 2015 and 2017; the report also used 2009 and counted days at or above 25 µg/m³, which needs daily data.',
  },
  {
    key: 'smokeRecent',
    label: 'Wildfire smoke PM2.5, 2017-2022',
    category: 'exposure',
    format: 'count',
    source: CANUE,
    caveat: 'Mean summer smoke PM2.5 for 2017-2020 and 2022, the seasons that hit the north hardest.',
  },
  { key: 'ozone2015', label: 'Ozone', category: 'exposure', format: 'count', source: CANUE },
  // Sensitivity
  { key: 'under5', label: 'Children under 5', category: 'sensitivity', format: 'rawPercent', source: CENSUS },
  {
    key: 'under19',
    label: 'Children and youth under 20',
    category: 'sensitivity',
    format: 'rawPercent',
    source: CENSUS,
  },
  { key: 'over65', label: 'Adults 65 and over', category: 'sensitivity', format: 'rawPercent', source: CENSUS },
  { key: 'asthma', label: 'Asthma prevalence', category: 'sensitivity', format: 'rawPercent', source: MHCCA },
  { key: 'copd', label: 'COPD prevalence', category: 'sensitivity', format: 'rawPercent', source: MHCCA },
  { key: 'diabetes', label: 'Diabetes prevalence', category: 'sensitivity', format: 'rawPercent', source: MHCCA },
  {
    key: 'heartFailure',
    label: 'Heart failure prevalence',
    category: 'sensitivity',
    format: 'rawPercent',
    source: MHCCA,
  },
  {
    key: 'hypertension',
    label: 'Hypertension prevalence',
    category: 'sensitivity',
    format: 'rawPercent',
    source: MHCCA,
  },
  // Adaptive capacity (higher values mean less capacity to adapt)
  {
    key: 'noCert',
    label: 'No certificate, diploma or degree',
    category: 'adaptiveCapacity',
    format: 'rawPercent',
    source: CENSUS,
  },
  { key: 'licoAt', label: 'Low income (LICO-AT)', category: 'adaptiveCapacity', format: 'rawPercent', source: CENSUS },
  {
    key: 'materialDep',
    label: 'Material deprivation score',
    category: 'adaptiveCapacity',
    format: 'count',
    source: CANUE,
  },
  { key: 'socialDep', label: 'Social deprivation score', category: 'adaptiveCapacity', format: 'count', source: CANUE },
  {
    key: 'neitherLang',
    label: 'Speaks neither English nor French',
    category: 'adaptiveCapacity',
    format: 'rawPercent',
    source: CENSUS,
  },
  { key: 'visMin', label: 'Visible minority', category: 'adaptiveCapacity', format: 'rawPercent', source: CENSUS },
  {
    key: 'indigenous',
    label: 'Indigenous identity',
    category: 'adaptiveCapacity',
    format: 'rawPercent',
    source: CENSUS,
  },
  { key: 'female', label: 'Women+', category: 'adaptiveCapacity', format: 'rawPercent', source: CENSUS },
  { key: 'immigrants', label: 'Immigrants', category: 'adaptiveCapacity', format: 'rawPercent', source: CENSUS },
  {
    key: 'recentImm',
    label: 'Recent immigrants (2016-2021)',
    category: 'adaptiveCapacity',
    format: 'rawPercent',
    source: CENSUS,
  },
  {
    key: 'nonPerm',
    label: 'Non-permanent residents',
    category: 'adaptiveCapacity',
    format: 'rawPercent',
    source: CENSUS,
  },
  {
    key: 'unemployment',
    label: 'Unemployment rate',
    category: 'adaptiveCapacity',
    format: 'rawPercent',
    source: CENSUS,
  },
  {
    key: 'notSuitable',
    label: 'Crowded housing (not suitable)',
    category: 'adaptiveCapacity',
    format: 'rawPercent',
    source: CENSUS,
  },
  {
    key: 'majorRepairs',
    label: 'Dwellings needing major repairs',
    category: 'adaptiveCapacity',
    format: 'rawPercent',
    source: CENSUS,
  },
  {
    key: 'onePersonHh',
    label: 'One-person households',
    category: 'adaptiveCapacity',
    format: 'rawPercent',
    source: CENSUS,
  },
  { key: 'popDensity', label: 'Population density', category: 'adaptiveCapacity', format: 'count', source: CENSUS },
  {
    key: 'nonurban',
    label: 'Non-urban (under 400 people per km²)',
    category: 'adaptiveCapacity',
    format: 'count',
    source: CENSUS,
    caveat: "1 where the DA has fewer than 400 people per km², the report's non-urban definition.",
  },
  {
    key: 'lowTransit',
    label: 'Commuters not using public transit',
    category: 'adaptiveCapacity',
    format: 'rawPercent',
    source: CENSUS,
  },
  {
    key: 'lackOfGreen',
    label: 'Lack of green space',
    category: 'adaptiveCapacity',
    format: 'count',
    source: CANUE,
    caveat: 'One minus the median Landsat NDVI of 2015.',
  },
]

const GENERIC_COMPONENT: Record<ClimateHealthCategory, ScoreMetricDefinition['component']> = {
  exposure: 'environmentalBurden',
  sensitivity: 'sensitivity',
  adaptiveCapacity: 'adaptiveCapacity',
}

export const CLIMATE_HEALTH_INDICATOR_KEYS = SEEDS.map((seed) => seed.key)

export const CLIMATE_HEALTH_METRICS: ScoreMetricDefinition[] = SEEDS.map((seed) => ({
  key: `${CLIMATE_HEALTH_METRIC_PREFIX}${seed.key}`,
  label: seed.label,
  shortLabel: seed.label,
  description: `${seed.label} per dissemination area (${CLIMATE_HEALTH_CATEGORY_LABELS[seed.category].toLowerCase()}), from the PGMaps reconstruction of the VCH/Fraser Health climate-health vulnerability indicators.`,
  format: seed.format,
  category: 'climateHealth',
  direction: 'higherIsWorse',
  component: GENERIC_COMPONENT[seed.category],
  climateHealthCategory: seed.category,
  dataSourceLabel: seed.source,
  spatialMethod: 'directBoundaryJoin',
  uncertainty: seed.caveat ? 'high' : 'medium',
  caveat: seed.caveat,
  directionLabel: 'higher means more vulnerable',
  freshnessLabel: seed.source === CENSUS ? '2021 Census' : seed.source === MHCCA ? 'MHCCA release' : 'See source',
  comparisonBasis: 'Dissemination areas of the chosen climate-health region',
  valueBehavior: 'continuous',
  missingDataPolicy: 'excludeRegion',
  proxyLevel: 'proxy',
  boundarySources: ['census'],
  boundaryLevels: ['da', 'bcDaSimplified'],
  boundaryRequirementLabel: 'Available only for census dissemination areas.',
}))

export const CLIMATE_HEALTH_METRIC_KEYS = CLIMATE_HEALTH_METRICS.map((metric) => metric.key)

export function climateHealthIndicatorKey(metricKey: ScoreMetricKey): string | null {
  return metricKey.startsWith(CLIMATE_HEALTH_METRIC_PREFIX)
    ? metricKey.slice(CLIMATE_HEALTH_METRIC_PREFIX.length)
    : null
}

export const CLIMATE_HEALTH_CATEGORY_BY_METRIC: ReadonlyMap<ScoreMetricKey, ClimateHealthCategory> = new Map(
  SEEDS.map((seed) => [`${CLIMATE_HEALTH_METRIC_PREFIX}${seed.key}`, seed.category]),
)

/** Indicator weights (0-100, within their category) keyed by the indicator's short key. */
export function climateHealthWeights(indicatorWeights: Record<string, number>): ScoreMetricWeightMap {
  return Object.fromEntries(
    Object.entries(indicatorWeights).map(([key, weight]) => [`${CLIMATE_HEALTH_METRIC_PREFIX}${key}`, weight]),
  ) as ScoreMetricWeightMap
}
