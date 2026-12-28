import type {
  ResearchRecord,
  ResearchRecordsLocation,
  ResearchRecordsOverview,
  ResearchRecordsTimelineBucket,
} from './researchRecordsTypes'

// Market codes such as US also occur in place names, including Australia.
export function matchHubMarket(records: ResearchRecord[], query: string) {
  const term = query.trim().toLowerCase()
  if (!term) return records
  const market = records.filter((record) => record.tags[0]?.toLowerCase() === term)
  return market.length ? market : records
}

export function normalizeHubs(input: unknown, categories: readonly string[]) {
  const rows = (input as { hubs?: unknown } | null)?.hubs
  if (!Array.isArray(rows) || !rows.length) throw new Error('The IEA snapshot has no hub records.')
  const locations: ResearchRecordsLocation[] = []
  const records: ResearchRecord[] = []
  for (const [index, row] of rows.entries()) {
    const { hub_name: name, market, type, longitude: lon, latitude: lat, value } = row ?? {}
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof market !== 'string' ||
      !market.trim() ||
      !categories.includes(type) ||
      !Number.isFinite(lon) ||
      Math.abs(lon) > 180 ||
      !Number.isFinite(lat) ||
      Math.abs(lat) > 90 ||
      (value !== null && (!Number.isFinite(value) || value < 0))
    ) {
      throw new Error(`Invalid IEA record ${index + 1}. Check the source legend and refresh the project.`)
    }
    // Two statuses may share both a name and a location. Never merge them or add their MW.
    const id = `hub-${index}`
    locations.push({
      id,
      name,
      coordinates: { lat, lon },
      coordinateSource: 'IEA',
      measurement: { group: market, value, unit: 'MW', category: type },
      totalPublications: 1,
      byDecade: {},
      resourceTypes: { [type]: 1 },
    })
    records.push({
      id: index,
      title: name,
      author: null,
      tags: [market],
      locationIds: [id],
      resourceType: type,
      resourceTypeMain: type,
      publicationYear: null,
      decade: null,
    })
  }
  const total = records.length
  const overview: ResearchRecordsOverview = {
    submissionsTotal: total,
    linkedRowsTotal: total,
    linkedUniquePairs: total,
    submissionsWithLocations: total,
    submissionsWithoutLocations: 0,
    locationsTotal: total,
    locationsWithCoordinates: total,
    yearRange: null,
  }
  const timeline: ResearchRecordsTimelineBucket[] = []
  return [overview, records, locations, timeline] as const
}
