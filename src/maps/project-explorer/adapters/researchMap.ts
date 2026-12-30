import { filterResearchRecords, summarizeResearchDecades } from './filterResearchRecords'
import type { ResearchRecordsTimelineBucket } from './researchRecordsTypes'
import type { ExplorerLocationFeatureProperties, ResearchRecord, ResearchRecordsLocation } from './researchRecordsTypes'
import type { ProjectMapExplorerWorkspaceDef } from '@/lib/projectTypes'
export function researchMap(
  filteredSubmissions: ResearchRecord[],
  locations: ResearchRecordsLocation[],
  regionalLocationIds: ReadonlySet<string>,
  categories: ProjectMapExplorerWorkspaceDef['data']['categories'],
) {
  const resourceTypeColors = Object.fromEntries(categories.map((t) => [t.id, t.color]))
  const regionalOnlySubmissions = filteredSubmissions.filter(
    (submission) =>
      submission.locationIds.length > 0 && submission.locationIds.every((id) => regionalLocationIds.has(id)),
  )
  const stats = new Map<string, { count: number; resourceTypes: Record<string, number> }>()
  for (const submission of filteredSubmissions) {
    for (const locationId of submission.locationIds) {
      const current = stats.get(locationId) ?? { count: 0, resourceTypes: {} }
      current.count += 1
      current.resourceTypes[submission.resourceTypeMain] = (current.resourceTypes[submission.resourceTypeMain] ?? 0) + 1
      stats.set(locationId, current)
    }
  }

  const filteredLocations = locations
    .filter((location) => !regionalLocationIds.has(location.id))
    .map((location) => ({
      ...location,
      filteredCount: stats.get(location.id)?.count ?? 0,
      filteredResourceTypes: stats.get(location.id)?.resourceTypes ?? {},
    }))
    .filter((location) => location.filteredCount > 0)
    .sort((a, b) => b.filteredCount - a.filteredCount || (b.measurement?.value ?? 0) - (a.measurement?.value ?? 0))
  const maxCount = Math.max(1, ...filteredLocations.map((location) => location.filteredCount))
  const locationGeoJSON: GeoJSON.FeatureCollection<GeoJSON.Point, ExplorerLocationFeatureProperties> = {
    type: 'FeatureCollection',
    features: filteredLocations
      .filter((location) => location.coordinates)
      .map((location) => {
        const dominantType =
          Object.entries(location.filteredResourceTypes).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'other'
        return {
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [location.coordinates!.lon, location.coordinates!.lat],
          },
          properties: {
            id: location.id,
            name: location.name,
            count: location.filteredCount,
            color: resourceTypeColors[dominantType] ?? resourceTypeColors.other ?? '#94a3b8',
            radius: location.measurement
              ? 3 + Math.sqrt(location.measurement.value ?? 0) * 0.14
              : 6 + Math.sqrt(location.filteredCount / maxCount) * 20,
            dominantType,
            bandCounts: categories.map((category) => location.filteredResourceTypes[category.id] ?? 0),
          },
        }
      }),
  }

  return { filteredLocations, locationGeoJSON, regionalOnlySubmissions, resourceTypeColors }
}

type ResearchSelection = {
  submissions: ResearchRecord[]
  locations: ResearchRecordsLocation[]
  regionalLocationIds: ReadonlySet<string>
  categories: ProjectMapExplorerWorkspaceDef['data']['categories']
  decades: ResearchRecordsTimelineBucket[]
  searchFields: Parameters<typeof filterResearchRecords>[3]
  searchQuery: string
  selectedTypes: Set<string>
  effectiveDecade: number | null
  locationFilterId: string | null
  excludedLocationIds: ReadonlySet<string>
}

function typeCounts(rows: ResearchRecord[]) {
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.resourceTypeMain, (counts.get(row.resourceTypeMain) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])
}

// Keep each facet's own choices available while applying the other filters.
export function selectResearch({
  submissions,
  locations,
  regionalLocationIds,
  categories,
  decades,
  searchFields,
  searchQuery,
  selectedTypes,
  effectiveDecade,
  locationFilterId,
  excludedLocationIds,
}: ResearchSelection) {
  const matching = filterResearchRecords(
    submissions,
    searchQuery,
    selectedTypes,
    searchFields,
    null,
    locationFilterId,
    excludedLocationIds,
  )
  const filteredDecades = summarizeResearchDecades(matching, decades)
  const filteredSubmissions = effectiveDecade === null ? matching : matching.filter((r) => r.decade === effectiveDecade)
  const map = researchMap(filteredSubmissions, locations, regionalLocationIds, categories)
  const filteredStats = {
    totalPublications: filteredSubmissions.length,
    activeLocations: map.filteredLocations.length,
    activeGroups: new Set(map.filteredLocations.flatMap((loc) => (loc.measurement ? [loc.measurement.group] : [])))
      .size,
    typeBreakdown: typeCounts(filteredSubmissions),
  }
  const allResourceTypes = selectedTypes.size
    ? typeCounts(
        filterResearchRecords(
          submissions,
          searchQuery,
          new Set(),
          searchFields,
          effectiveDecade,
          locationFilterId,
          excludedLocationIds,
        ),
      )
    : filteredStats.typeBreakdown
  const counts = new Map<string, number>()
  for (const record of filterResearchRecords(submissions, searchQuery, selectedTypes, searchFields, effectiveDecade)) {
    for (const id of record.locationIds) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  const availableLocations = locations
    .filter(
      (l) =>
        !regionalLocationIds.has(l.id) &&
        (counts.has(l.id) || excludedLocationIds.has(l.id) || l.id === locationFilterId),
    )
    .map((l) => ({ ...l, filteredCount: counts.get(l.id) ?? 0 }))
    .sort((a, b) => b.filteredCount - a.filteredCount)
  return { ...map, filteredDecades, filteredSubmissions, filteredStats, allResourceTypes, availableLocations }
}

export function activeResearchDecade(
  decades: ResearchRecordsTimelineBucket[],
  timeline: boolean,
  selectedDecade: number | null,
  timelineDecade: number | null,
) {
  return timeline ? (timelineDecade ?? decades.at(-1)?.decade ?? null) : selectedDecade
}

export function toggleResearchId(current: ReadonlySet<string>, id: string) {
  const next = new Set(current)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}

export const RESEARCH_PAGE_SIZE = 20
export const RESEARCH_BOUNDARY = {
  opacity: 0.18,
  min: 0.05,
  max: 0.6,
  step: 0.01,
  fillColor: '#3b82f6',
  lineColor: '#2563eb',
  lineOpacity: 0.85,
  lineWidth: 2,
} as const

/** Only the package's exact, official polygon can be used for this regional overlay. */
export function researchBoundaryData(source: GeoJSON.FeatureCollection, idProperty: string, featureId: string) {
  const feature = source.features.find(
    (candidate) =>
      String(idProperty === 'id' ? (candidate.id ?? candidate.properties?.id) : candidate.properties?.[idProperty]) ===
      featureId,
  )
  if (!feature || (feature.geometry?.type !== 'Polygon' && feature.geometry?.type !== 'MultiPolygon')) {
    throw new Error('The configured watershed boundary was not found.')
  }
  const data: GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon> = {
    type: 'FeatureCollection',
    features: [feature as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>],
  }
  return data
}

export function researchLegend(
  categories: ProjectMapExplorerWorkspaceDef['data']['categories'],
  counts: Array<[string, number]>,
) {
  const byId = new Map(counts)
  return categories.map(({ id, label, color }) => ({
    id,
    label,
    color,
    detail: (byId.get(id) ?? 0).toLocaleString('en-CA'),
  }))
}

export function locationResources(counts: Record<string, number>, limit: number) {
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
}

export const storyThemes = (tags: string[]) => tags.map((tag) => tag.replace(/-/g, ' ')).join(', ')
