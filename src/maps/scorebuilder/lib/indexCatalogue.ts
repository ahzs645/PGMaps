import { SCORE_BUILDER_EXAMPLES, SCORE_METRICS, SCORE_PRESETS } from '../constants'
import type { ScoreExample, ScorePreset } from '../types'
import type { BoundarySource, RegionLevel } from '@/lib/studyArea/types'
import { LAB_URL_PARAMS, RECIPE_URL_PARAM, getScoreLab } from './labs'
import { presetStudyArea } from './presets'
import { recipeBoundaryLabel, sourceLabelsForWeights } from './recipeCatalogue'

/**
 * Every index PGMaps holds, in one list: the Labs page and the Index Lab's Recipes both show it.
 *
 * The recipes themselves stay in `constants/presets.ts` and `constants/examples.ts`; what they
 * cannot say for themselves is written here: the topic, how far the method can be trusted, and what
 * a high score means. That last one is read off the scoring, never off the recipe's name, because
 * several recipes named for a gap score the gap lowest. A new preset or example needs a row, and
 * `indexCatalogue.test.ts` fails until it has one.
 */

export const INDEX_THEMES = [
  { id: 'climate', label: 'Climate & heat' },
  { id: 'equity', label: 'Equity & burden' },
  { id: 'livability', label: 'Livability' },
  { id: 'access', label: 'Access & walkability' },
  { id: 'air', label: 'Air quality' },
  { id: 'housing', label: 'Housing & land' },
  { id: 'food', label: 'Food & safety' },
  { id: 'economy', label: 'Economy' },
  { id: 'nature', label: 'Nature, water & forests' },
] as const

export type IndexThemeId = (typeof INDEX_THEMES)[number]['id']

/** How the number came to be, from someone else's published figure to a mix made here. */
export const INDEX_BASES = {
  published: { label: 'Published', description: 'The publisher’s own values, not recomputed.' },
  derived: { label: 'PGMaps-derived', description: 'Computed here from published inputs, by the publisher’s guide.' },
  rebuilt: { label: 'Rebuilt method', description: 'A published method rebuilt with public data.' },
  adapted: { label: 'Adapted framework', description: 'Borrows a published framework; not the official index.' },
  local: { label: 'Local screen', description: 'Hand-set weights on local data; not a validated index.' },
} as const

export type IndexBasis = keyof typeof INDEX_BASES
export type IndexCoverage = 'pg' | 'bc'

export type IndexRecipeRef = { kind: 'example' | 'preset'; key: string }

export interface IndexVariant {
  /** The study area it opens on, in words. */
  area: string
  /** What sets it apart, when that is not its study area: another measure of the same index. */
  name?: string
  href: string
  /** Absent for a published index or a page of its own. */
  recipe?: IndexRecipeRef
  coverage: IndexCoverage
}

export interface IndexEntry {
  id: string
  /** `recipe` opens the Index Lab, `published` the Density Lab, `page` a page of its own. */
  kind: 'recipe' | 'published' | 'page'
  label: string
  summary: string
  /** Completes "A high score means…". Absent where one direction would mislead. */
  high?: string
  theme: IndexThemeId
  basis: IndexBasis
  sources: string[]
  /** The first one is what the entry opens; the rest are other study areas or versions of it. */
  variants: [IndexVariant, ...IndexVariant[]]
  /** Every preset and example the entry stands for, including exact copies that add no variant. */
  recipeKeys: string[]
  /** The page that explains the index, when there is one. */
  about?: { label: string; href: string }
  search: string
}

interface RecipeRow {
  /** The first key names the entry; the others are the same index on another area, or exact copies. */
  keys: [string, ...string[]]
  theme: IndexThemeId
  basis: IndexBasis
  high: string
  label?: string
  summary?: string
  /** The study area of a key, where the level's own name would mislead. */
  areas?: Record<string, string>
}

const row = (
  theme: IndexThemeId,
  basis: IndexBasis,
  keys: string | [string, ...string[]],
  high: string,
  extra: Pick<RecipeRow, 'label' | 'summary' | 'areas'> = {},
): RecipeRow => ({ theme, basis, keys: typeof keys === 'string' ? [keys] : keys, high, ...extra })

const VCH_FH = 'Vancouver Coastal + Fraser dissemination areas'
const CLIMATE_REPORT = 'rebuilt from the 2020 VCH, Fraser Health and UBC report'

const RECIPE_ROWS: readonly RecipeRow[] = [
  // Climate & heat
  row('climate', 'rebuilt', ['climateHeatPg', 'climateHeatVchFh'], 'more vulnerable to extreme heat', {
    label: 'Extreme heat vulnerability',
    summary: `Exposure, sensitivity and adaptive capacity, ${CLIMATE_REPORT}.`,
    areas: { climateHeatVchFh: VCH_FH },
  }),
  row('climate', 'rebuilt', ['climateSmokePg', 'climateSmokeVchFh'], 'more vulnerable to wildfire smoke', {
    label: 'Wildfire smoke vulnerability',
    summary: `Smoke days, health and social sensitivity, ${CLIMATE_REPORT}.`,
    areas: { climateSmokeVchFh: VCH_FH },
  }),
  row('climate', 'rebuilt', ['climateFloodPg', 'climateFloodVchFh'], 'more vulnerable to flooding', {
    label: 'Flooding vulnerability',
    summary: `Floodplain exposure, sensitivity and adaptive capacity, ${CLIMATE_REPORT}.`,
    areas: { climateFloodVchFh: VCH_FH },
  }),
  row('climate', 'rebuilt', ['climateOzonePg', 'climateOzoneVchFh'], 'more vulnerable to ground-level ozone', {
    label: 'Ground-level ozone vulnerability',
    summary: `Ozone, health and social sensitivity, ${CLIMATE_REPORT}.`,
    areas: { climateOzoneVchFh: VCH_FH },
  }),
  row('climate', 'local', ['climateCommunityHealth', 'pgClimateHealthVulnerabilityDa'], 'more vulnerable'),
  row('climate', 'local', 'heatReliefPriority', 'a higher priority for heat relief'),
  row('climate', 'local', ['heatShadeNeedProxy', 'heatShadeNeedDa'], 'more need for shade and cooling'),
  row('climate', 'local', ['shadeGapHeatMap', 'shadeGapHeatMapDa'], 'a larger shade and cooling gap'),
  row('climate', 'local', ['canopyCoolingHeatMap', 'canopyCoolingHeatMapDa'], 'better canopy and cooling access'),
  row('climate', 'local', 'fewTreesAndLosing', 'less tree canopy, and more of it lost since 2019'),
  row('climate', 'local', 'smokeVulnerabilityProxy', 'more vulnerable to smoke'),
  row('climate', 'local', 'floodVulnerabilityProxy', 'more vulnerable to flooding'),
  row('climate', 'local', 'communityResilienceProxy', 'more resilient'),

  // Equity & burden
  row('equity', 'rebuilt', 'bcEnviroScreenReconstruction', 'more cumulative burden'),
  row('equity', 'adapted', 'cumulativeEquityBurden', 'more overlapping burden and need'),
  row(
    'equity',
    'adapted',
    ['pgEnvironmentalJusticeProxy', 'pgEnvironmentalJusticeProxyDa'],
    'more burden, more vulnerability and less access',
  ),
  row(
    'equity',
    'adapted',
    ['pgSocialEnvironmentalRank', 'pgSocialEnvironmentalRankDa'],
    'more social vulnerability and local burden',
  ),
  row('equity', 'adapted', 'healthyPlanCimdCanopy', 'high deprivation and little tree canopy'),
  row('equity', 'adapted', 'healthyPlanEconomicParks', 'high economic dependency and poor park access'),
  row('equity', 'adapted', 'deprivedFarFromJobs', 'high deprivation and few jobs in reach'),
  row('equity', 'local', 'investmentPriority', 'more burden, more need and less capacity'),
  row('equity', 'local', 'industrialBurdenProxy', 'more local burden'),

  // Livability
  row('livability', 'local', 'greenestNeighbourhoods', 'more parks and trails, and more people per km²'),
  row('livability', 'local', 'livabilityIndex', 'more parks, food and monitoring, with less crowding'),
  row('livability', 'local', 'livabilityDa', 'more parks, food, monitoring and people'),
  row('livability', 'local', 'communityLivabilityCt', 'more parks, food, monitoring and people'),
  row('livability', 'local', 'completeNeighbourhood', 'a fuller mix of services, parks and housing'),
  row(
    'livability',
    'local',
    'completeNeighbourhoodDa',
    'a fuller mix of services, parks and housing, with crime counted more heavily',
  ),
  row('livability', 'local', 'environmentalHealth', 'greener, better monitored and less crowded'),
  row(
    'livability',
    'adapted',
    'hbeLinkagesIndex',
    'a stronger built environment: more services, parks and transit, with less crime and deprivation',
  ),
  row('livability', 'adapted', 'hbeCompleteNeighbourhood', 'more services, parks, transit and housing choice'),
  row('livability', 'adapted', 'hbeNaturalEnvironmentAccess', 'better access to parks, canopy and cooling'),

  // Access & walkability
  row('access', 'adapted', ['pedestrianNetworkStudyMi', 'pedestrianNetworkStudyMiDa'], 'easier to walk'),
  row('access', 'local', 'activeLivingWalkability', 'easier to walk and stay active'),
  row('access', 'local', 'accessPg15Minute', 'more kinds of destination within reach'),
  row('access', 'adapted', 'hbeActiveTransportation', 'better transit and trails'),
  row('access', 'local', 'transitAccess', 'better stop coverage, near more people'),
  row('access', 'local', 'transitEquity', 'less transit service, in denser and more dependent areas'),
  row('access', 'local', 'parkAccessEquity', 'less park access, in denser and more deprived areas', {
    summary: 'Park reach on foot and by transit, weighted towards denser and more deprived areas.',
  }),
  row('access', 'local', 'farFromCareAfterSnow', 'further from doctors and a pharmacy after snow'),
  row('access', 'local', 'hardOnWheels', 'more steep or narrow sidewalks, and more main streets with none'),
  row('access', 'local', 'parkAccessDa', 'better park access: the gaps score lowest'),
  row(
    'access',
    'local',
    'schoolExposureMobility',
    'better parks, trails and air monitoring, with less crime and food risk',
  ),
  row(
    'access',
    'local',
    'schoolExposureMobilityDa',
    'better parks and trails, with less crime, food risk and air monitoring',
  ),

  // Air quality
  row('air', 'local', ['sensorGapEquity', 'sensorGapEquityDa'], 'more people and weaker monitoring'),
  row('air', 'local', 'monitoringGapProxy', 'more people and weaker monitoring'),
  row('air', 'local', 'airQualityGapsCt', 'better monitored: the gaps score lowest'),
  row('air', 'local', 'lowCostSensorDeploymentDa', 'better covered: places that need sensors score lowest'),
  row('air', 'local', 'balancedCoverage', 'denser and more varied monitoring'),
  row('air', 'local', 'lowCostExpansion', 'more community sensors already in place'),
  row('air', 'local', 'referenceNetwork', 'more reference-grade monitoring'),
  row('air', 'local', 'provincialAirQualityHa', 'better monitored'),
  row('air', 'local', 'hsdaSensorCoverage', 'better monitored: the gaps score lowest'),
  row('air', 'local', 'lhaMonitoringComparison', 'better monitored'),
  row('air', 'local', 'lhaLowCostExpansion', 'more community sensors already: expansion targets score lowest'),
  row('air', 'local', 'chsaSensorCoverage', 'better monitored: the gaps score lowest'),
  row('air', 'local', 'chsaReferenceGaps', 'more reference stations: the gaps score lowest'),

  // Housing & land
  row('housing', 'local', 'housingAffordability', 'lower values and more housing choice'),
  row('housing', 'local', 'housingAffordabilityDa', 'lower values and more housing choice; vacant land is not counted'),
  row('housing', 'local', 'housingClimateRisk', 'more housing stress and climate risk'),
  row('housing', 'local', 'housingClimateRetrofitNeed', 'more need for retrofits'),
  row('housing', 'adapted', 'hbeHousingQualityHazards', 'cheaper, newer housing with fewer hazards'),
  row('housing', 'local', ['redevelopmentPressure', 'redevelopmentPressureDa'], 'more pressure to redevelop'),

  // Food & safety
  row('food', 'local', 'foodSafetyAccess', 'more places to eat and fewer violations'),
  row('food', 'local', 'foodSafetyCt', 'more places to eat and lower inspection risk'),
  row('food', 'local', 'foodAccessDa', 'more places to eat and lower risk: underserved areas score lowest'),
  row('food', 'adapted', 'hbeFoodAccessResilience', 'better food access and lower inspection risk'),
  row('food', 'local', ['foodInspectionRisk', 'foodInspectionRiskDa'], 'more inspection risk'),
  row('food', 'local', 'safetyPressure', 'more recorded crime'),
  row('food', 'local', 'crimePressureDa', 'more recorded crime'),
]

function labHrefFor(
  lab: 'index' | 'density',
  area: { boundarySource: BoundarySource; boundaryLevel: string },
  params: Record<string, string>,
): string {
  const query = new URLSearchParams({ src: area.boundarySource, level: area.boundaryLevel, ...params })
  return `${getScoreLab(lab).path}?${query}`
}

/** Prince George's own areas, against the ones that reach past it. */
function coverageOf(boundarySource: BoundarySource, boundaryLevel: string): IndexCoverage {
  if (boundarySource === 'census') return boundaryLevel === 'bcDaSimplified' ? 'bc' : 'pg'
  return boundarySource === 'cityCommunity' || boundarySource === 'cityPG' ? 'pg' : 'bc'
}

type Recipe = { kind: 'example'; value: ScoreExample } | { kind: 'preset'; value: ScorePreset }

function recipeOf(key: string): Recipe {
  const example = SCORE_BUILDER_EXAMPLES.find((entry) => entry.key === key)
  if (example) return { kind: 'example', value: example }
  const preset = SCORE_PRESETS.find((entry) => entry.key === key)
  if (preset) return { kind: 'preset', value: preset }
  throw new Error(`The index catalogue lists "${key}", which is neither a preset nor an example.`)
}

function recipeVariant(recipe: Recipe, areas: RecipeRow['areas']): IndexVariant {
  const study: { boundarySource: BoundarySource; boundaryLevel: string } =
    recipe.kind === 'example' ? recipe.value : presetStudyArea(recipe.value)
  return {
    area: areas?.[recipe.value.key] ?? recipeBoundaryLabel(study.boundaryLevel),
    href: labHrefFor('index', study, { [RECIPE_URL_PARAM]: recipe.value.key }),
    recipe: { kind: recipe.kind, key: recipe.value.key },
    coverage: coverageOf(study.boundarySource, study.boundaryLevel),
  }
}

/** The topic is a filter of its own: its name here would make every climate index match "heat". */
function searchText(entry: Omit<IndexEntry, 'search'>, extra: string[] = []): string {
  return [
    entry.label,
    entry.summary,
    entry.high ?? '',
    INDEX_BASES[entry.basis].label,
    ...entry.sources,
    ...entry.variants.flatMap(({ area, name }) => (name ? [area, name] : [area])),
    ...extra,
  ]
    .join(' ')
    .toLowerCase()
}

function recipeEntry(source: RecipeRow): IndexEntry {
  const recipes = source.keys.map(recipeOf)
  const [first] = recipes
  // An exact copy that opens on the same study area is the same choice twice.
  const variants: IndexVariant[] = []
  for (const variant of recipes.map((recipe) => recipeVariant(recipe, source.areas))) {
    if (!variants.some((known) => known.area === variant.area)) variants.push(variant)
  }
  const entry = {
    id: first.value.key,
    kind: 'recipe' as const,
    label: source.label ?? first.value.label,
    summary: source.summary ?? (first.kind === 'example' ? first.value.question : first.value.description),
    high: source.high,
    theme: source.theme,
    basis: source.basis,
    sources: sourceLabelsForWeights(first.value.weights),
    variants: variants as [IndexVariant, ...IndexVariant[]],
    recipeKeys: [...source.keys],
  }
  return {
    ...entry,
    search: searchText(
      entry,
      recipes.map((recipe) => recipe.value.label),
    ),
  }
}

interface PublishedRow {
  id: string
  label: string
  summary: string
  high: string
  theme: IndexThemeId
  basis: IndexBasis
  source: string
  area: { boundarySource: BoundarySource; boundaryLevel: RegionLevel }
  /** Metric key, and how to name it when the entry carries more than one. */
  metrics: Array<[metric: string, name?: string]>
  about?: IndexEntry['about']
}

const FSA = { boundarySource: 'postal', boundaryLevel: 'fsa' } as const
const REGIONAL_DISTRICTS = { boundarySource: 'regionalDistrict', boundaryLevel: 'regionalDistrict' } as const
const PG_DAS = { boundarySource: 'census', boundaryLevel: 'da' } as const
const PG_COMMUNITIES = { boundarySource: 'cityCommunity', boundaryLevel: 'communityPolygon' } as const
const ECONOMIC_DEPENDENCIES = { label: 'Economic dependencies', href: '/projects/bc-economic-dependencies' }

const PUBLISHED_ROWS: readonly PublishedRow[] = [
  {
    id: 'mhcca-cvi',
    label: 'MHCCA Climate Vulnerability Index',
    summary: 'The dashboard’s climate vulnerability score for B.C. postal areas, today and under projected climate.',
    high: 'more vulnerable',
    theme: 'climate',
    basis: 'published',
    source: 'MHCCA',
    area: FSA,
    metrics: [
      ['publishedIndex.cviObserved', 'Observed'],
      ['publishedIndex.cviProjected', 'Projected'],
    ],
    about: { label: 'Indicators and method', href: '/projects/climate-vulnerability' },
  },
  {
    id: 'cimd',
    label: 'Canadian Index of Multiple Deprivation (2021)',
    summary: 'Statistics Canada’s four deprivation dimensions, and a composite added up here by its user guide.',
    high: 'more deprivation on that measure',
    theme: 'equity',
    basis: 'derived',
    source: 'Statistics Canada',
    area: PG_DAS,
    metrics: [
      ['cimdComposite', 'Composite'],
      ['cimdResidentialInstability', 'Residential instability'],
      ['cimdEconomicDependency', 'Economic dependency'],
      ['cimdSituationalVulnerability', 'Situational vulnerability'],
      ['cimdEthnoCulturalComposition', 'Ethno-cultural composition'],
    ],
  },
  {
    id: 'community-walkability',
    label: 'Community walkability scores',
    summary: 'Five walkability scores worked out ahead of time for the city’s 31 community areas.',
    high: 'easier to walk',
    theme: 'access',
    basis: 'local',
    source: 'Walk',
    area: PG_COMMUNITIES,
    metrics: [
      ['communityWalkBalanced', 'Balanced'],
      ['communityWalkInfrastructure', 'Infrastructure'],
      ['communityWalkAccess', 'Access'],
      ['communityWalkSafetyAdjusted', 'Safety-adjusted'],
      ['communityWalkSupplementedLocal', 'Supplemented'],
    ],
  },
  {
    id: 'forest-vulnerability',
    label: 'Forest Vulnerability Index',
    summary: 'How exposed a regional district is to a forestry downturn: income reliance against diversity, 2020.',
    high: 'more vulnerable',
    theme: 'economy',
    basis: 'published',
    source: 'BC Stats',
    area: REGIONAL_DISTRICTS,
    metrics: [
      ['publishedIndex.forestVulnerability', 'Vulnerability'],
      ['publishedIndex.forestDependency', 'Forestry income share'],
    ],
    about: ECONOMIC_DEPENDENCIES,
  },
  {
    id: 'economic-diversity',
    label: 'Economic Diversity Index',
    summary: 'How evenly a regional district’s income spreads over its sources, 2020.',
    high: 'more diverse',
    theme: 'economy',
    basis: 'published',
    source: 'BC Stats',
    area: REGIONAL_DISTRICTS,
    metrics: [['publishedIndex.economicDiversity']],
    about: ECONOMIC_DEPENDENCIES,
  },
]

function publishedEntry(source: PublishedRow): IndexEntry {
  const area = recipeBoundaryLabel(source.area.boundaryLevel)
  const variants = source.metrics.map(([metric, name]) => {
    if (!SCORE_METRICS.some((entry) => entry.key === metric)) {
      throw new Error(`The index catalogue maps "${metric}", which is not a metric.`)
    }
    return {
      area,
      name,
      href: labHrefFor('density', source.area, { [LAB_URL_PARAMS.densityMetric]: metric }),
      coverage: coverageOf(source.area.boundarySource, source.area.boundaryLevel),
    }
  }) as [IndexVariant, ...IndexVariant[]]
  const entry = {
    id: source.id,
    kind: 'published' as const,
    label: source.label,
    summary: source.summary,
    high: source.high,
    theme: source.theme,
    basis: source.basis,
    sources: [source.source],
    variants,
    recipeKeys: [],
    about: source.about,
  }
  return { ...entry, search: searchText(entry) }
}

/** Indices with a map of their own, whose areas or scale the labs do not score. */
const PAGE_ROWS: ReadonlyArray<
  Pick<IndexEntry, 'id' | 'label' | 'summary' | 'theme' | 'basis' | 'high'> & {
    source: string
    area: string
    href: string
  }
> = [
  {
    id: 'aqhi',
    label: 'Air Quality Health Index',
    summary: 'Current and forecast health risk from air pollution, by reporting area.',
    high: 'more health risk',
    theme: 'air',
    basis: 'published',
    source: 'B.C. government',
    area: 'AQHI areas',
    href: '/dev/gov/air?view=aqhi',
  },
  {
    id: 'drought-levels',
    label: 'B.C. drought levels',
    summary: 'The province’s drought level, 0 to 5, for each basin through the season.',
    high: 'more severe drought',
    theme: 'nature',
    basis: 'published',
    source: 'B.C. government',
    area: 'Drought basins',
    href: '/misc?tab=drought',
  },
  {
    id: 'canue',
    label: 'CANUE exposure measures',
    summary: 'Yearly air, greenness, climate and neighbourhood measures from the health research consortium.',
    theme: 'climate',
    basis: 'published',
    source: 'CANUE',
    area: 'Postal codes',
    href: '/misc?tab=canue',
  },
  {
    id: 'grizzly-rank',
    label: 'Grizzly bear conservation rank',
    summary: 'Conservation concern, density, threats and mortality for each population unit.',
    theme: 'nature',
    basis: 'published',
    source: 'Environmental Reporting BC',
    area: 'Grizzly population units',
    href: '/projects/grizzly-bear-conservation-bc',
  },
  {
    id: 'roadless-areas',
    label: 'Roadless areas',
    summary: 'Share of each ecoregion that lies more than 500 metres from a road.',
    high: 'more land away from roads',
    theme: 'nature',
    basis: 'published',
    source: 'Environmental Reporting BC',
    area: 'Ecoregions',
    href: '/projects/roadless-areas-bc-ecoregions',
  },
  {
    id: 'bec-protected',
    label: 'Ecosystem protection',
    summary: 'How evenly protected areas represent the province’s 213 ecosystem units.',
    theme: 'nature',
    basis: 'published',
    source: 'Published study',
    area: 'BEC units',
    href: '/projects/bec-protected-areas',
  },
  {
    id: 'invasive-species',
    label: 'Aquatic invasive species',
    summary: 'Occurrence records summarized by drainage unit, with freshwater fish on their own.',
    high: 'more invasive species recorded',
    theme: 'nature',
    basis: 'derived',
    source: 'Environmental Reporting BC',
    area: 'Ecological drainage units',
    href: '/projects/invasive-species-bc',
  },
  {
    id: 'forest-drought-risk',
    label: 'Forest drought risk',
    summary: 'Published estimates of drought risk to tree species, by site.',
    high: 'more risk',
    theme: 'nature',
    basis: 'published',
    source: 'Published study',
    area: 'BEC site series',
    href: '/dev/forestry/drought-risk',
  },
  {
    id: 'watershed-eca',
    label: 'Equivalent clearcut area',
    summary: 'How much of a watershed still behaves like a fresh cut, from its harvest and regrowth.',
    high: 'more of the watershed disturbed',
    theme: 'nature',
    basis: 'derived',
    source: 'B.C. government',
    area: 'Watersheds',
    href: '/dev/forestry/eca',
  },
]

function pageEntry({ source, area, href, ...rest }: (typeof PAGE_ROWS)[number]): IndexEntry {
  const entry = {
    ...rest,
    kind: 'page' as const,
    sources: [source],
    variants: [{ area, href, coverage: 'bc' as const }] as [IndexVariant],
    recipeKeys: [],
  }
  return { ...entry, search: searchText(entry) }
}

/** Published and rebuilt indices come before the local screens of the same topic; other pages come last. */
const BASIS_ORDER: readonly IndexBasis[] = ['published', 'derived', 'rebuilt', 'adapted', 'local']

export const INDEX_CATALOGUE: readonly IndexEntry[] = [
  ...PUBLISHED_ROWS.map(publishedEntry),
  ...RECIPE_ROWS.map(recipeEntry),
  ...PAGE_ROWS.map(pageEntry),
]

export interface IndexFilter {
  query?: string
  theme?: IndexThemeId | null
  coverage?: IndexCoverage | null
  kinds?: ReadonlyArray<IndexEntry['kind']>
}

export function filterIndexCatalogue({ query = '', theme, coverage, kinds }: IndexFilter): IndexEntry[] {
  const terms = query.trim().toLowerCase().split(/\s+/)
  return INDEX_CATALOGUE.filter(
    (entry) =>
      (!kinds || kinds.includes(entry.kind)) &&
      (!theme || entry.theme === theme) &&
      (!coverage || entry.variants.some((variant) => variant.coverage === coverage)) &&
      terms.every((term) => entry.search.includes(term)),
  )
}

/** Entries by topic, in the topics' order, leaving out a topic with none. */
export function groupIndexEntries(entries: readonly IndexEntry[]) {
  return INDEX_THEMES.map((theme) => ({
    theme,
    entries: entries
      .filter((entry) => entry.theme === theme.id)
      .sort(
        (a, b) =>
          Number(a.kind === 'page') - Number(b.kind === 'page') ||
          BASIS_ORDER.indexOf(a.basis) - BASIS_ORDER.indexOf(b.basis),
      ),
  })).filter((group) => group.entries.length > 0)
}

/** The entry a recipe belongs to, so the map can say what its high scores mean. */
export function indexEntryForRecipe(key: string | null | undefined): IndexEntry | null {
  return key ? (INDEX_CATALOGUE.find((entry) => entry.recipeKeys.includes(key)) ?? null) : null
}
