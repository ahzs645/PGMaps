import type { BoundarySource, RegionLevel, StudyAreaRegion } from '@/lib/studyArea/types'
import type { ScorePaletteKey } from './constants/paletteTypes'
import type { BcEnviroScreenFormulaSettings } from './lib/bcEnviroScreenFormula'
import type { ClimateHealthCategory, ClimateHealthRegion } from './constants/climateHealthMetrics'
import type { WalkabilitySurfaceModel } from './lib/walkabilitySurface'
import {
  AREA_MEASURE_CATEGORY_LABELS,
  AREA_MEASURE_DESCRIPTION,
  AREA_MEASURE_LABEL,
  type AreaMeasureCategory,
} from './constants/areaMeasureMetrics'

export type ScoreMetricCategory =
  | 'airQuality'
  | 'parksRec'
  | 'heatShade'
  | 'foodSafety'
  | 'demographics'
  | 'property'
  | 'safety'
  | 'transit'
  | 'walkability'
  | 'deprivation'
  | 'healthyPlanPg'
  | 'bcEnviroScreen'
  | 'climateHealth'
  | 'publishedIndex'
  | AreaMeasureCategory
  | 'custom'

export type ScoreIndexModule =
  | 'socialVulnerability'
  | 'environmentalBurden'
  | 'healthVulnerability'
  | 'climateBurden'
  | 'localContext'

export type ScoreIndexDomain =
  | 'demographics'
  | 'socioeconomic'
  | 'housing'
  | 'airPollution'
  | 'builtEnvironment'
  | 'transportationInfrastructure'
  | 'foodSafety'
  | 'publicSafety'
  | 'heat'
  | 'wildfire'
  | 'extremeEvents'
  | 'healthConditions'
  | 'monitoring'
  | 'services'

export type ScoreMetricValueBehavior = 'continuous' | 'inverseContinuous' | 'topTertileFlag'
export type ScoreMissingDataPolicy = 'neutral' | 'zero' | 'excludeRegion' | 'zeroWithFlag'

export type BuiltInScoreMetricKey =
  // Air Quality
  | 'overallDensity'
  | 'lowCostDensity'
  | 'referenceDensity'
  | 'networkVariety'
  | 'parameterVariety'
  | 'activeShare'
  | 'monitorCount'
  // Parks & Recreation
  | 'parkDensity'
  | 'parkAreaRatio'
  | 'trailDensity'
  | 'amenityDensity'
  | 'parkAccessGap1Mile'
  // Heat & Shade
  | 'treeDensity'
  | 'matureTreeDensity'
  | 'forestAreaRatio'
  | 'coolingFacilityDensity'
  | 'responseFacilityDensity'
  // Food Safety
  | 'restaurantDensity'
  | 'foodRiskScore'
  | 'criticalViolationRate'
  | 'followUpRate'
  // Demographics
  | 'populationDensity'
  // Property
  | 'parcelDensity'
  | 'avgAssessedValue'
  | 'valueGrowth10y'
  | 'buildingAge'
  | 'pre1980HousingShare'
  | 'vacantParcelShare'
  | 'multiFamilyShare'
  | 'commercialShare'
  | 'landValueShare'
  // Safety
  | 'crimeDensity'
  | 'crimePerCapita'
  | 'recentCrimeShare'
  // Transit
  | 'transitStopDensity'
  | 'accessibleTransitStopDensity'
  | 'transitShelterDensity'
  | 'frequentTransitStopAccess'
  | 'transitServiceSpan'
  | 'transitTripsPerStop'
  | 'accessibleFrequentTransitAccess'
  // Walkability / Pedestrian Network Study
  | 'sidewalkDensity'
  | 'walkwayDensity'
  | 'walkabilityIntersectionDensity'
  | 'walkabilityCrossingDensity'
  | 'childcareDensity'
  | 'walkabilityPoiDensity'
  | 'class3CrosswalkDensity'
  | 'pedestrianCrashDensity'
  // Community walkability variants (precomputed, community boundary only)
  | 'communityWalkBalanced'
  | 'communityWalkInfrastructure'
  | 'communityWalkAccess'
  | 'communityWalkSafetyAdjusted'
  | 'communityWalkSupplementedLocal'
  // Walkability MI raster aggregated into the active boundary (zonal mean band)
  | 'walkabilityMiSurface'
  // Accessibility
  | 'parkWalk10Access'
  | 'parkWalk20Access'
  | 'coolingWalk15Access'
  | 'parkTransit20Access'
  | 'serviceAccessComposite'
  // Shade and deprivation
  | 'canopyProxyRatio'
  | 'shadeGap'
  | 'cimdComposite'
  | 'cimdResidentialInstability'
  | 'cimdEconomicDependency'
  | 'cimdSituationalVulnerability'
  | 'cimdEthnoCulturalComposition'
  // Recipe-created / HealthyPlan PG metrics
  | 'healthyFoodOutletAccess1km'
  | 'retailServiceAccess1km'
  | 'educationFacilityAccess1km'
  | 'geocodedBusinessDensity'

export type ScoreMetricKey = BuiltInScoreMetricKey | (string & {})
export type ScoreMetricFormat =
  | 'index'
  | 'density'
  | 'count'
  | 'ratio'
  | 'percent'
  | 'rawPercent'
  | 'currency'
  | 'years'
  | 'minutes'
export type ScoreNormalizationMethod = 'minMax' | 'winsorizedMinMax' | 'percentile' | 'zScore'
export type ScoreVisualOutputMode = 'interpolated' | 'binned'
/**
 * How the interpolated ramp maps scores to colors.
 * - `relative` stretches colors between the current lowest/highest scores (max contrast, recolors on every edit).
 * - `absolute` maps colors to a fixed 0-100 score so they stay put as the model changes.
 */
export type ScoreMapColorScale = 'relative' | 'absolute'
export type ScoreAggregationMethod =
  | 'additive'
  | 'geometric'
  | 'cumulativeBurden'
  | 'modulePercentileRankedSum'
  | 'bcEnviroScreenProduct'
  | 'healthyPlanPairwisePriority'
  | 'accessThreshold'
  | 'climateHealthCategories'
export type ScoreNormalizationScope = 'activeBoundaryLevel'
export type ScoreMetricDirection = 'higherIsBetter' | 'higherIsWorse'
export type ScoreMetricComponent =
  | 'monitoringAdequacy'
  | 'serviceAccess'
  | 'environmentalBurden'
  | 'sensitivity'
  | 'adaptiveCapacity'
  | 'housingPressure'
  | 'safetyPressure'
  | 'bcEnviroScreenExposures'
  | 'bcEnviroScreenEnvironmentalEffects'
  | 'bcEnviroScreenSensitivePopulations'
  | 'bcEnviroScreenSocioeconomicFactors'
export type ScoreSpatialMethod =
  | 'pointInPolygon'
  | 'centroidInPolygon'
  | 'midpointInPolygon'
  | 'directBoundaryJoin'
  | 'derivedRatio'
  | 'bufferAreaIntersection'
export type ScoreUncertaintyLevel = 'low' | 'medium' | 'high'

export interface ScoreMethodSettings {
  normalization: ScoreNormalizationMethod
  aggregation: ScoreAggregationMethod
  missingData: 'zero' | 'neutral'
  sensitivity: boolean
  normalizationScope: ScoreNormalizationScope
  visualOutput: ScoreVisualOutputMode
  /** Color scaling for the interpolated ramp (binned output is always absolute). */
  mapColorScale: ScoreMapColorScale
  /** User-chosen gradient palette, or null to auto-pick from the active preset/example. */
  paletteOverride: ScorePaletteKey | null
  healthyPlanPriority: {
    demographicMetric: ScoreMetricKey | null
    environmentMetric: ScoreMetricKey | null
  }
  accessThreshold: {
    minimumAccess: number
    minimumHits: number
  }
  bcEnviroScreenComponentWeights: {
    exposures: number
    environmentalEffects: number
    sensitivePopulations: number
    socioeconomicFactors: number
  }
  bcEnviroScreenFormula: BcEnviroScreenFormulaSettings
  /**
   * The climate-health vulnerability method (`climateHealthCategories`): the group of dissemination
   * areas scored together, and the weight of each category's score in the index.
   */
  climateHealth: {
    region: ClimateHealthRegion
    categoryWeights: Record<ClimateHealthCategory, number>
  }
  metricModuleOverrides: Partial<Record<ScoreMetricKey, ScoreIndexModule>>
}

export interface ScoreMetricDefinition {
  key: ScoreMetricKey
  label: string
  shortLabel: string
  description: string
  format: ScoreMetricFormat
  /** The most it counts to; a value there reads as "this or more". */
  cap?: number
  category: ScoreMetricCategory
  direction: ScoreMetricDirection
  component: ScoreMetricComponent
  dataSourceLabel: string
  spatialMethod: ScoreSpatialMethod
  uncertainty: ScoreUncertaintyLevel
  caveat?: string
  directionLabel: string
  sourceUrl?: string
  freshnessLabel: string
  comparisonBasis: string
  indexModule?: ScoreIndexModule
  indexDomain?: ScoreIndexDomain
  valueBehavior?: ScoreMetricValueBehavior
  missingDataPolicy?: ScoreMissingDataPolicy
  proxyLevel?: 'official' | 'proxy' | 'experimental'
  bcEnviroScreenComponent?: 'exposures' | 'environmentalEffects' | 'sensitivePopulations' | 'socioeconomicFactors'
  /** The climate-health category an indicator scores in under `climateHealthCategories`. */
  climateHealthCategory?: ClimateHealthCategory
  /**
   * Boundary sources the metric actually populates on. Omitted means "every
   * boundary"; a list means the metric is joined from a snapshot that only
   * exists for those sources, so weighting it anywhere else contributes nothing.
   */
  boundarySources?: BoundarySource[]
  /** Narrower than `boundarySources`, for metrics published at one level of a hierarchy. */
  boundaryLevels?: RegionLevel[]
  /** Shown in place of the description when the metric is unavailable on the active boundary. */
  boundaryRequirementLabel?: string
}

export type ScoreMetricWeightMap = Record<ScoreMetricKey, number>
export type ScoreMetricValueMap = Record<ScoreMetricKey, number>
export type ScoreMetricRangeMap = Record<ScoreMetricKey, { min: number; max: number }>

export type ScoreBuilderRegion = StudyAreaRegion

export interface ScorePreset {
  key: string
  label: string
  description: string
  weights: ScoreMetricWeightMap
  methodSettings?: Partial<ScoreMethodSettings>
  boundarySources?: BoundarySource[]
  recommendedBoundarySource?: BoundarySource
  recommendedBoundaryLevel?: RegionLevel
  /** Model for the walkability source surface; see `WalkabilitySurfaceModel`. */
  walkabilitySurface?: WalkabilitySurfaceModel
}

export interface ScorePresetMethodology {
  purpose: string
  components: string[]
  normalization: string
  knownLimits: string[]
  dataNeeded: string[]
  proxy: boolean
}

export interface ScoreExample {
  key: string
  label: string
  question: string
  description: string
  boundarySource: BoundarySource
  boundaryLevel: string
  dataSources: ScoreDataSource[]
  networkFilter: 'all' | 'none' | string[]
  weights: ScoreMetricWeightMap
  methodSettings?: Partial<ScoreMethodSettings>
  /** Model for the walkability source surface; see `WalkabilitySurfaceModel`. */
  walkabilitySurface?: WalkabilitySurfaceModel
}

export interface RegionDataCounts {
  monitorCount: number
  lowCostCount: number
  referenceCount: number
  activeCount: number
  /** Monitors whose feed reports a status at all; the denominator of the active share. */
  statusKnownCount: number
  parkCount: number
  parkAreaSqKm: number
  trailCount: number
  trailLengthKm: number
  amenityCount: number
  restaurantCount: number
  /** Restaurants with a Low, Moderate or High hazard rating: the food risk denominator. */
  restaurantRatedCount: number
  restaurantHazardSum: number
  inspectionCount: number
  criticalViolationCount: number
  followUpInspectionCount: number
  populationSum: number
  parcelCount: number
  assessedValueSum: number
  landValueSum: number
  buildingValueSum: number
  propertyGrowthSum: number
  propertyGrowthCount: number
  yearBuiltSum: number
  yearBuiltCount: number
  pre1980BuildingCount: number
  vacantParcelCount: number
  multiFamilyParcelCount: number
  commercialParcelCount: number
  crimeCount: number
  recentCrimeCount: number
  transitStopCount: number
  accessibleTransitStopCount: number
  transitShelterCount: number
  frequentTransitStopCount: number
  accessibleFrequentTransitStopCount: number
  transitTripCount: number
  transitServiceSpanSum: number
  sidewalkLengthKm: number
  walkwayLengthKm: number
  walkabilityIntersectionCount: number
  walkabilityCrossingCount: number
  childcareCount: number
  walkabilityPoiCount: number
  class3CrosswalkCount: number
  pedestrianCrashCount: number
  treeCount: number
  matureTreeCount: number
  forestAreaSqKm: number
  canopyProxyAreaSqKm: number
  coolingFacilityCount: number
  responseFacilityCount: number
  healthyFoodOutletAccessCount: number
  retailServiceAccessCount: number
  educationFacilityAccessCount: number
  geocodedBusinessCount: number
  cimdJoinedCount: number
  cimdPopulationWeight: number
  cimdCompositeSum: number
  cimdResidentialInstabilitySum: number
  cimdEconomicDependencySum: number
  cimdSituationalVulnerabilitySum: number
  cimdEthnoCulturalCompositionSum: number
  bcEnviroScreenJoinedCount: number
  climateHealthJoinedCount: number
  /** 1 when a published index covers the region. */
  publishedIndexJoinedCount: number
  /** The area measures joined to the region, by metric key; null where one had nothing to measure. */
  areaMeasures?: Readonly<Partial<Record<ScoreMetricKey, number | null>>>
}

export interface RegionEquityAudit {
  referenceRank: number | null
  rankDelta: number
  referenceScore: number | null
  deprivationQuintile: number | null
  burdenOverlap: number
  cutoffWarning: string | null
}

export interface HealthyPlanPriorityAudit {
  demographicMetric: ScoreMetricKey
  environmentMetric: ScoreMetricKey
  demographicRank: number | null
  environmentRank: number | null
  priorityScore: number | null
  priorityColor: string | null
  equityPriority: boolean
}

export interface ScoreModuleResult {
  key: ScoreIndexModule
  label: string
  rawScore: number
  rank: number
  activeMetricCount: number
  missingMetricCount: number
}

export interface ScoreDomainResult {
  key: ScoreIndexDomain
  label: string
  module: ScoreIndexModule
  score: number
  activeMetricCount: number
}

export interface ScoredBoundaryRegion {
  region: ScoreBuilderRegion
  metrics: ScoreMetricValueMap
  normalizedMetrics: ScoreMetricValueMap
  /** What each term added: see `ContributionUnit` in `lib/termContributions.ts`. Read it with `getScoreDrivers`. */
  contributions: ScoreMetricValueMap
  counts: RegionDataCounts
  score: number
  scoreColor: string
  rank: number
  dataCoverageScore: number
  rankConfidence: 'Stable priority' | 'Borderline priority' | 'Sensitive result' | 'Not tested'
  rankInterval: [number, number]
  scoreInterval: [number, number]
  comparisonUniverseLabel: string
  equityAudit: RegionEquityAudit
  scoreMethodLabel?: string
  healthyPlanPriority?: HealthyPlanPriorityAudit
  moduleScores?: ScoreModuleResult[]
  domainScores?: ScoreDomainResult[]
  missingDataFlags?: string[]
  bcEnviroScreen?: {
    components: Record<
      'exposures' | 'environmentalEffects' | 'sensitivePopulations' | 'socioeconomicFactors',
      number | null
    >
    landscapeBurdenScore: number | null
    populationCharacteristicsScore: number | null
    formulaMode: BcEnviroScreenFormulaSettings['mode']
    formulaExpression: string
    formulaError: string | null
    missingIndicators: ScoreMetricKey[]
    sourceStatusWarnings: string[]
  }
}

export interface ScoreComponentSummary {
  key: string
  label: string
  score: number
  /** Part of `shareOf`, 0 to 1; `null` where the method gives the part none. */
  weightShare: number | null
  shareOf: string
  activeMetricCount: number
}

export interface RobustnessResult {
  regionId: string
  regionName: string
  baseRank: number
  medianRank: number
  rankInterval: [number, number]
  scoreInterval: [number, number]
  stability: 'stable' | 'moderate' | 'sensitive'
  topDrivers: ScoreMetricKey[]
}

export type ScoreDataSource =
  | 'airQuality'
  | 'parks'
  | 'heatShade'
  | 'restaurants'
  | 'census'
  | 'bcAssessment'
  | 'crime'
  | 'transit'
  | 'walkability'
  | 'deprivation'
  | 'healthyPlanPg'
  | 'bcEnviroScreen'
  | 'climateHealth'
  | 'publishedIndex'
  | 'areaMeasure'

export type ScoreFilterKey = 'requireCoverage' | 'requirePopulation' | 'requireParks' | 'limitCrime' | 'limitFoodRisk'

/**
 * Share of a region's weighted metrics that must have real data before it is
 * ranked. Below this the zero-fill dominates and the region scores mid-pack on
 * the strength of missing data alone.
 */
export const MINIMUM_DATA_COVERAGE = 0.6

export type ScoreFilterState = Record<ScoreFilterKey, boolean>

export interface ScoreBandSummary {
  key: 'high' | 'moderate' | 'low' | 'watchlist'
  label: string
  description: string
  min: number
  max: number
  count: number
}

export interface ScenarioComparison {
  label: string
  currentTopName: string | null
  currentTopScore: number
  referenceTopName: string | null
  referenceTopScore: number
  averageDelta: number
  topChanged: boolean
  /** Share of the weight trials that kept the top area; `null` when none were run. */
  stableTopShare: number | null
  /** Mean places an area moved across the weight trials; `null` when none were run. */
  averageRankShift: number | null
  changedMost: Array<{ regionId: string; regionName: string; delta: number }>
  alwaysHighPriority: Array<{ regionId: string; regionName: string }>
  sensitiveRegions: Array<{ regionId: string; regionName: string; rankShift: number }>
}

export const SCORE_DATA_SOURCES: Array<{ id: ScoreDataSource; label: string; description: string }> = [
  { id: 'airQuality', label: 'Air Quality', description: 'Sensor network coverage and diversity' },
  { id: 'parks', label: 'Parks & Trails', description: 'Parks, trails, and amenity infrastructure' },
  { id: 'heatShade', label: 'Heat & Shade', description: 'Tree inventory, forest cover, and cooling-access proxies' },
  { id: 'restaurants', label: 'Food Safety', description: 'Restaurant inspection coverage' },
  { id: 'census', label: 'Demographics', description: 'Census population data (PG area)' },
  { id: 'bcAssessment', label: 'BC Assessment', description: 'Parcel values, housing mix, age, and growth' },
  { id: 'crime', label: 'Crime', description: 'Prince George crime density, per-capita risk, and recency' },
  { id: 'transit', label: 'Transit', description: 'City of Prince George transit stops and stop amenities' },
  {
    id: 'walkability',
    label: 'Walkability',
    description: 'Pedestrian network study layers and public-data supplements',
  },
  { id: 'deprivation', label: 'Deprivation', description: 'Statistics Canada CIMD deprivation context' },
  {
    id: 'healthyPlanPg',
    label: 'HealthyPlan PG',
    description: 'Education, food, retail/service, and geocoded business point datasets',
  },
  {
    id: 'bcEnviroScreen',
    label: 'BC EnviroScreen',
    description: 'Calculation-ready reconstruction inputs for all 89 BC Local Health Areas',
  },
  {
    id: 'climateHealth',
    label: 'Climate & Health',
    description: 'Heat, flood, smoke and ozone vulnerability indicators for BC dissemination areas',
  },
  {
    id: 'publishedIndex',
    label: 'Published Indices',
    description: 'MHCCA climate vulnerability by postal area and BC economic profiles by regional district',
  },
  {
    id: 'areaMeasure',
    label: AREA_MEASURE_LABEL,
    description: AREA_MEASURE_DESCRIPTION,
  },
]

export const METRIC_CATEGORY_LABELS: Record<ScoreMetricCategory, string> = {
  airQuality: 'Air Quality',
  parksRec: 'Parks & Recreation',
  heatShade: 'Heat & Shade',
  foodSafety: 'Food Safety',
  demographics: 'Demographics',
  property: 'Property & Housing',
  safety: 'Safety',
  transit: 'Transit',
  walkability: 'Walkability',
  deprivation: 'Deprivation',
  healthyPlanPg: 'HealthyPlan PG',
  bcEnviroScreen: 'BC EnviroScreen',
  climateHealth: 'Climate & Health',
  publishedIndex: 'Published Indices',
  ...AREA_MEASURE_CATEGORY_LABELS,
  custom: 'Custom',
}
