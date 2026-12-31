import { ENMODS_CATEGORIES, categoryIndex, type EnmodsCategoryId } from '@/lib/mapApps/monitoringLegend'
/**
 * EnMoDS sampling locations: the bcdatamapper snapshot (`datascrapers/bc/enmods`),
 * synced to `/data/enmods/` by `npm run data:sync-from-bcdatamapper`.
 *
 * DOM-free: loading takes a signal, filtering and grouping are pure.
 */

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

export { ENMODS_CATEGORIES, categoryIndex, type EnmodsCategoryId }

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
    if (!withinWindow(p.LATEST_FIELD_VISIT, filter.visitedSince)) return false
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

export const locationTitle = (location: EnmodsPlacedLocation) => location.properties.NAME || location.properties.ID

export function sitePermits(p: EnmodsProperties, authorizations: EnmodsAuthorizations) {
  return (p.GROUP_NAMES ?? []).map((permit) => ({ permit, holder: authorizations[permit]?.description || undefined }))
}

export function withinWindow(visit: string | undefined, since: string | null) {
  return !since || (!!visit && visit >= since)
}

/** Both clients resolve versioned files and validate the complete collection before dropping unmapped rows. */
export async function readEnmods(
  json: <T>(path: string) => Promise<T>,
  missingHolders?: (error: unknown) => EnmodsAuthorizations,
): Promise<EnmodsData> {
  const manifest = await json<EnmodsManifest>(ENMODS_BASE + 'manifest.json')
  const [collection, authorizations] = await Promise.all([
    json<GeoJSON.FeatureCollection<GeoJSON.Point | null, EnmodsProperties>>(
      ENMODS_BASE + manifest.files.locations.path,
    ),
    json<EnmodsAuthorizations>(ENMODS_BASE + manifest.files.authorizations.path).catch(missingHolders),
  ])
  if (collection.type !== 'FeatureCollection' || collection.features.length !== manifest.locations) {
    throw new Error('The EnMoDS snapshot does not match its manifest.')
  }
  return { manifest, locations: collection.features, authorizations }
}
