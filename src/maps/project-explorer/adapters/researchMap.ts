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
    .sort((a, b) => b.filteredCount - a.filteredCount)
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
            radius: 6 + Math.sqrt(location.filteredCount / maxCount) * 20,
            dominantType,
            bandCounts: categories.map((category) => location.filteredResourceTypes[category.id] ?? 0),
          },
        }
      }),
  }

  return { filteredLocations, locationGeoJSON, regionalOnlySubmissions, resourceTypeColors }
}
