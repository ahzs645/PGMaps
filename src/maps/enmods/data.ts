/**
 * EnMoDS sampling locations: the bcdatamapper snapshot (`datascrapers/bc/enmods`),
 * synced to `/data/enmods/` by `npm run data:sync-from-bcdatamapper`.
 *
 * DOM-free: loading takes a signal, filtering and grouping are pure.
 */
import { fetchJson } from '@/lib/fetchJson'

export const ENMODS_BASE = '/data/enmods/'
export const ENMODS_CATALOGUE =
  'https://catalogue.data.gov.bc.ca/dataset/environmental-monitoring-data-system-enmods-spatial-sampling-locations'
export const ENMODS_VIEWER = 'https://experience.arcgis.com/experience/4a3bef7e2fe548ae8ec345af94611028'
export const ENMODS_PROGRAM = 'https://www2.gov.bc.ca/gov/content?id=BDE7F9F4BC4546629582CEBC4ABC8101'

export interface EnmodsProperties {
  ID: string
  NAME?: string
  DESCRIPTION?: string
  TYPE?: string
  ELEVATION?: number
  ELEVATION_UNITS?: string
  WELL_IDENTIFICATION_TAG_NO?: string
  /** Calendar dates, YYYY-MM-DD. */
  ESTABLISHED_DATE?: string
  CLOSED_DATE?: string
  LATEST_FIELD_VISIT?: string
  OBSERVATION_COUNT?: number
  FIELD_VISIT_COUNT?: number
  /** Authorization numbers; see `EnmodsAuthorizations`. */
  GROUP_NAMES?: string[]
  GEOREFERENCE_SOURCE?: string
  WATERSHED_GROUP_CD?: string
  WATERSHED_GROUP_NAME?: string
}

export type EnmodsLocation = GeoJSON.Feature<GeoJSON.Point | null, EnmodsProperties>
export type EnmodsPlacedLocation = GeoJSON.Feature<GeoJSON.Point, EnmodsProperties>
export type EnmodsAuthorizations = Record<string, { description: string; type: string }>

export interface EnmodsManifest {
  licence: string
  generatedAt: string
  locations: number
  withoutCoordinates: number
  authorizations: number
  observations: number
  sources: { locations: { lastModified: string | null; package: string } }
  files: { locations: { path: string }; authorizations: { path: string } }
}

export interface EnmodsData {
  manifest: EnmodsManifest
  locations: EnmodsLocation[]
  authorizations: EnmodsAuthorizations
}

/** The map's colour groups. Every source type belongs to exactly one; an unknown type is Other. */
export const ENMODS_CATEGORIES = [
  {
    id: 'surface',
    label: 'Surface water',
    color: '#2563eb',
    types: ['River, Stream, or Creek', 'Lake or Pond', 'Marine', 'Estuary', 'Ditch or Culvert', 'Detention Pond'],
  },
  {
    id: 'ground',
    label: 'Groundwater',
    color: '#0d9488',
    types: ['Well', 'Seepage or Seepage Pools', 'Infiltration Pond', 'Spring or Hot Spring'],
  },
  { id: 'air', label: 'Air', color: '#7c3aed', types: ['Stack', 'Air Quality', 'Open Burning'] },
  {
    id: 'discharge',
    label: 'Effluent and sewer',
    color: '#d97706',
    types: [
      'Outfall',
      'In-Plant',
      'Tile Field',
      'Irrigation Spray/Sludge',
      'Storm Sewer',
      'Septic Tank',
      'Combined Sewer',
    ],
  },
  {
    id: 'land',
    label: 'Land and waste',
    color: '#65a30d',
    types: ['Landfill', 'Land - Farm', 'Terrestrial', 'Storage'],
  },
  { id: 'other', label: 'Other or not stated', color: '#6b7280', types: [] },
] as const

export type EnmodsCategoryId = (typeof ENMODS_CATEGORIES)[number]['id']

const CATEGORY_INDEX_BY_TYPE = new Map<string, number>(
  ENMODS_CATEGORIES.flatMap((category, index) => category.types.map((type) => [type, index] as const)),
)
const OTHER_INDEX = ENMODS_CATEGORIES.length - 1

export function categoryIndex(type: string | undefined): number {
  return (type ? CATEGORY_INDEX_BY_TYPE.get(type) : undefined) ?? OTHER_INDEX
}

/** How recently a location was visited, the page's one time filter. */
export const RECENCY_OPTIONS = [
  { value: 'all', label: 'All', years: null },
  { value: '2y', label: 'Visited in 2 yrs', years: 2 },
  { value: '10y', label: 'Visited in 10 yrs', years: 10 },
] as const
export type Recency = (typeof RECENCY_OPTIONS)[number]['value']

/** The YYYY-MM-DD a recency window starts on, counted back from `today`. */
export function recencyCutoff(recency: Recency, today: Date): string | null {
  const years = RECENCY_OPTIONS.find((option) => option.value === recency)?.years
  if (!years) return null
  const cutoff = new Date(Date.UTC(today.getUTCFullYear() - years, today.getUTCMonth(), today.getUTCDate()))
  return cutoff.toISOString().slice(0, 10)
}

export interface EnmodsFilter {
  search: string
  categories: ReadonlySet<EnmodsCategoryId>
  /** Latest field visit on or after this date; null keeps every location, visited or not. */
  visitedSince: string | null
}

/** Locations the filter keeps. Search matches name, ID, description, type, watershed, permit and holder. */
export function filterLocations(
  locations: readonly EnmodsLocation[],
  authorizations: EnmodsAuthorizations,
  filter: EnmodsFilter,
): EnmodsLocation[] {
  const terms = filter.search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  return locations.filter(({ properties: p }) => {
    if (!filter.categories.has(ENMODS_CATEGORIES[categoryIndex(p.TYPE)].id)) return false
    if (filter.visitedSince && !(p.LATEST_FIELD_VISIT && p.LATEST_FIELD_VISIT >= filter.visitedSince)) return false
    if (!terms.length) return true
    const permits = p.GROUP_NAMES ?? []
    const text = [
      p.ID,
      p.NAME,
      p.DESCRIPTION,
      p.TYPE,
      p.WATERSHED_GROUP_NAME,
      p.WATERSHED_GROUP_CD,
      p.WELL_IDENTIFICATION_TAG_NO,
      ...permits,
      ...permits.map((permit) => authorizations[permit]?.description),
    ]
      .filter(Boolean)
      .join(' ')
      .toLocaleLowerCase()
    return terms.every((term) => text.includes(term))
  })
}

export const isPlaced = (location: EnmodsLocation): location is EnmodsPlacedLocation => location.geometry !== null

/** Count per category, in `ENMODS_CATEGORIES` order. */
export function countByCategory(locations: readonly EnmodsLocation[]): number[] {
  const counts = ENMODS_CATEGORIES.map(() => 0)
  for (const location of locations) counts[categoryIndex(location.properties.TYPE)] += 1
  return counts
}

export async function loadEnmods(signal: AbortSignal): Promise<EnmodsData> {
  const manifest = await fetchJson<EnmodsManifest>(`${ENMODS_BASE}manifest.json`, signal)
  const [collection, authorizations] = await Promise.all([
    fetchJson<GeoJSON.FeatureCollection<GeoJSON.Point | null, EnmodsProperties>>(
      ENMODS_BASE + manifest.files.locations.path,
      signal,
    ),
    fetchJson<EnmodsAuthorizations>(ENMODS_BASE + manifest.files.authorizations.path, signal),
  ])
  if (collection.type !== 'FeatureCollection' || collection.features.length !== manifest.locations) {
    throw new Error('The EnMoDS snapshot does not match its manifest.')
  }
  return { manifest, locations: collection.features, authorizations }
}
