/**
 * The food inspection records, read and merged as the Food map, the explorer and the score builder
 * show them. Plain: `fetch` and the files' addresses are passed in (`state/restaurants.ts` gives
 * them), so it imports no Effect and no browser global.
 */
import { getHazardRating } from './hazard'
import type { EstablishmentType, HazardRating, Restaurant, RestaurantStats } from './types'
import { normalizeViolation } from './violation-codes'

interface GeocodedLocation {
  dataset: string
  source_index: number
  latitude: number
  longitude: number
  google_geocoded_address?: string
  google_place_id?: string
  google_location_type?: string
  google_partial_match?: boolean
}

interface GeocodedLocationsFile {
  locations?: GeocodedLocation[]
}

/** The four files a read takes, by role. */
export interface RestaurantSources {
  restaurants: string
  classifications: string
  locationOverrides: string
  geocodedLocations: string
}

/** The files as root-relative paths; the browser's bindings resolve them with `withBase`. */
export const RESTAURANT_SOURCE_PATHS: RestaurantSources = {
  restaurants: '/data/restaurants.json',
  classifications: '/data/restaurant-classifications.json',
  locationOverrides: '/data/restaurant-location-overrides.json',
  geocodedLocations: '/data/ui/restaurant-locations.json',
}

interface JsonResponse {
  ok: boolean
  status: number
  json(): Promise<unknown>
}

export type RestaurantFetch = (url: string, init?: { signal?: AbortSignal }) => Promise<JsonResponse>

/**
 * Reads the records and merges in the classifications, location overrides and geocoded places.
 * Only the records file must answer; the other three fall back to nothing.
 */
export async function loadRestaurants(
  fetch: RestaurantFetch,
  sources: RestaurantSources,
  signal?: AbortSignal,
): Promise<Restaurant[]> {
  const [response, clsResponse, locationResponse, geocodedResponse] = await Promise.all([
    fetch(sources.restaurants, { signal }),
    fetch(sources.classifications, { signal }),
    fetch(sources.locationOverrides, { signal }),
    fetch(sources.geocodedLocations, { signal }),
  ])
  if (!response.ok) {
    throw new Error(`Failed to load data: ${response.status}`)
  }
  const data = (await response.json()) as Restaurant[]
  const classifications = (clsResponse.ok ? await clsResponse.json() : {}) as Record<string, EstablishmentType>
  const locationOverrides = (locationResponse.ok ? await locationResponse.json() : {}) as Record<
    string,
    { latitude: number; longitude: number }
  >
  const geocodedFile = (geocodedResponse.ok ? await geocodedResponse.json() : {}) as GeocodedLocationsFile
  const restaurantGeocodes = new Map(
    (geocodedFile.locations ?? [])
      .filter((location) => location.dataset === 'restaurants')
      .map((location) => [location.source_index, location]),
  )

  return data.map((r: Restaurant, index: number) => {
    const locationOverride = locationOverrides[r.name]
    const geocodedLocation = restaurantGeocodes.get(index)
    // Backfill junk "Critical"/"Repeat" violation titles with real rule text
    // once at load, so the panel, cards, and roulette all get clean data.
    const inspections = r.inspections?.map((inspection) => ({
      ...inspection,
      violations: inspection.violations?.map(normalizeViolation),
    }))
    return {
      ...r,
      inspections,
      latitude: locationOverride?.latitude ?? geocodedLocation?.latitude ?? r.latitude,
      longitude: locationOverride?.longitude ?? geocodedLocation?.longitude ?? r.longitude,
      google_geocoded_address: geocodedLocation?.google_geocoded_address,
      google_place_id: geocodedLocation?.google_place_id,
      google_location_type: geocodedLocation?.google_location_type,
      google_partial_match: geocodedLocation?.google_partial_match,
      establishment_type: classifications[r.name] || r.facility_type || 'Unknown',
    }
  })
}

/** The counts the Food map's sidebar shows. */
export function restaurantStats(restaurants: readonly Restaurant[]): RestaurantStats {
  const total = restaurants.length
  const geocoded = restaurants.filter((r) => r.latitude && r.longitude).length

  const byHazard = restaurants.reduce(
    (acc, r) => {
      const rating = getHazardRating(r)
      acc[rating] = (acc[rating] || 0) + 1
      return acc
    },
    {} as Record<HazardRating, number>,
  )

  const byFacilityType = restaurants.reduce(
    (acc, r) => {
      const type = r.establishment_type || r.facility_type || 'Unknown'
      acc[type] = (acc[type] || 0) + 1
      return acc
    },
    {} as Record<string, number>,
  )

  const totalInspections = restaurants.reduce((acc, r) => acc + (r.inspections?.length || 0), 0)

  const totalViolations = restaurants.reduce(
    (acc, r) => acc + (r.inspections || []).reduce((sum, insp) => sum + (insp.violations?.length || 0), 0),
    0,
  )

  return { total, geocoded, byHazard, byFacilityType, totalInspections, totalViolations }
}
