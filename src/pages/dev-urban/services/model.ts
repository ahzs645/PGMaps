import { circleCoordinates, distanceKm, geometryBounds } from '@pgmaps/geo-toolkit/calculations'
import {
  filterRecipePoints,
  pointRecordsFromFeatureCollection,
  type RecipePointRecord,
} from '@pgmaps/geo-toolkit/index-lab'
import { parseGtfsSummary } from '@/maps/scorebuilder/hooks/useTransitData'
import { HEALTHYPLAN_PG_STARTER_RECIPES, type MetricRecipe } from '@/maps/scorebuilder/lib/metricRecipes'
import type { ContextData, LngLat } from '../types'

export const MIN_RADIUS_M = 400
export const MAX_RADIUS_M = 2000
export const retailRecipe = HEALTHYPLAN_PG_STARTER_RECIPES.find(({ id }) => id === 'retailServiceAccess1km')
export const educationRecipe = HEALTHYPLAN_PG_STARTER_RECIPES.find(({ id }) => id === 'educationFacilityAccess1km')

/** Reuse Score Builder's categories. This study deliberately centres the
 * radius on the bounds midpoint or a chosen point, including outside the site. */
export function destinations(json: unknown, recipe?: MetricRecipe): RecipePointRecord[] {
  const collection = json as GeoJSON.FeatureCollection
  if (!recipe?.filters?.length || collection?.type !== 'FeatureCollection' || !Array.isArray(collection.features))
    throw Error('Missing service dataset or recipe.')
  const points = pointRecordsFromFeatureCollection(collection)
  if (
    !points.length ||
    points.length !== collection.features.length ||
    points.some(({ longitude, latitude }) => Math.abs(longitude) > 180 || Math.abs(latitude) > 90)
  )
    throw Error('Expected a collection of mapped destinations.')
  const records = filterRecipePoints(points, recipe.filters)
  if (!records.length) throw Error('The destination categories could not be read.')
  return records
}

export function callCounts(json: unknown) {
  // The original hook supplies zero for missing trips. Here we distinguish
  // explicit zero calls from unmatched or unusable schedule records.
  if (!Array.isArray(json)) throw Error('Missing transit schedule.')
  const summaries = parseGtfsSummary(
    json.filter((row) => {
      const calls = row?.weekdayTrips ?? row?.weekday_trips
      return Number.isSafeInteger(calls) && calls >= 0
    }),
  )
  if (!summaries.size) throw Error('No usable transit schedule records.')
  return summaries
}

export const LABELS = {
  retail: 'Retail and services',
  education: 'Education',
  stops: 'Bus stops',
  origin: 'Search centre',
}

export const CATEGORIES = ['retail', 'education', 'stops'] as const
export type DestinationKind = (typeof CATEGORIES)[number]
export const DESTINATION_SOURCES = {
  retail: 'HealthyPlan PG · © OpenStreetMap contributors (ODbL) and City of Prince George',
  education: 'HealthyPlan PG · BC Data Catalogue, Open Government Licence – British Columbia',
}

export function destinationInfo(kind: DestinationKind, row: RecipePointRecord) {
  const p = row.properties
  return {
    record: String(kind === 'stops' ? (p.StopID ?? '') : (row.id ?? '')).trim(),
    name: String(p.name || p.StopName || LABELS[kind]),
    category: String(p.category ?? (kind === 'stops' ? 'bus_stop' : kind)),
  }
}

type Kind = keyof typeof LABELS
interface Marker {
  kind: Kind
  name: string
  category: string
  record: string
  distance_m: number
  weekday_calls: number | null
}
type ServicePoint = GeoJSON.Feature<GeoJSON.Point, Marker>

export interface DestinationInventory {
  retail: RecipePointRecord[] | null
  education: RecipePointRecord[] | null
}
export interface Inputs extends DestinationInventory {
  stops: ContextData['stops'] | null
  gtfs: ReturnType<typeof callCounts> | null
}

export function serviceRecords(inventory: DestinationInventory, stops?: Inputs['stops']) {
  return {
    retail: inventory.retail,
    education: inventory.education,
    stops: stops ? pointRecordsFromFeatureCollection(stops) : null,
  }
}

type DestinationGroups = Record<DestinationKind, { properties: { category: string } }[]>

/** An available inventory with no hits yields zero. An absent source stays unknown. */
export function destinationCounts(records: ReturnType<typeof serviceRecords>, groups: DestinationGroups) {
  const count = (category: string) =>
    records.education ? groups.education.filter((row) => row.properties.category === category).length : null
  return {
    retail: records.retail ? groups.retail.length : null,
    education: records.education ? groups.education.length : null,
    child_care: count('child_care'),
    school_k12: count('school_k12'),
    post_secondary: count('post_secondary'),
    stops: records.stops ? groups.stops.length : null,
  }
}

/** Count records in each source separately. Several services may share a
 * building. The same bus can call at many stops, so do not sum stop counts. */
export function nearbyServices(origin: LngLat, radiusM: number, input: Inputs) {
  if (!(radiusM >= MIN_RADIUS_M && radiusM <= MAX_RADIUS_M)) throw RangeError('Choose a radius from 400 to 2,000 m.')
  if (!(Math.abs(origin[0]) <= 180 && Math.abs(origin[1]) < 90)) return null
  const { gtfs } = input
  const records = serviceRecords(input, input.stops)
  const { stops } = records
  const ring = circleCoordinates(origin, radiusM / 1000)
  const locations = Object.values(records).flatMap((rows) => (rows ?? []).map((p) => [p.longitude, p.latitude]))
  const bounds = geometryBounds({ type: 'MultiPoint', coordinates: locations })
  if (!bounds) return null
  const circle = geometryBounds({ type: 'LineString', coordinates: ring })!
  if (
    circle[0] > bounds[2] ||
    circle[1] > bounds[3] ||
    circle[2] < bounds[0] ||
    circle[3] < bounds[1] ||
    circle[2] - circle[0] > 180
  )
    return null

  let matched = 0
  function nearby(kind: DestinationKind): ServicePoint[] {
    const found: ServicePoint[] = []
    for (const row of records[kind] ?? []) {
      const info = destinationInfo(kind, row)
      const calls = kind === 'stops' ? (gtfs?.get(info.record)?.weekdayTrips ?? null) : null
      if (calls !== null) matched++
      const coords: LngLat = [row.longitude, row.latitude]
      const distance = distanceKm(origin, coords) * 1000
      if (distance > radiusM) continue
      found.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: coords },
        properties: {
          kind,
          ...info,
          distance_m: distance,
          weekday_calls: calls,
        },
      })
    }
    // Select the nearest by full precision, even for shops sharing a block.
    found.sort((a, b) => a.properties.distance_m - b.properties.distance_m)
    for (const { properties } of found) properties.distance_m = Math.round(properties.distance_m)
    return found
  }
  const groups = { retail: nearby('retail'), education: nearby('education'), stops: nearby('stops') }
  const schedules = groups.stops.filter((stop) => stop.properties.weekday_calls !== null)
  const points: GeoJSON.FeatureCollection<GeoJSON.Point, Marker> = {
    type: 'FeatureCollection',
    features: [
      ...groups.retail,
      ...groups.education,
      ...groups.stops,
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: origin },
        properties: {
          kind: 'origin',
          name: LABELS.origin,
          category: 'origin',
          record: '',
          distance_m: 0,
          weekday_calls: null,
        },
      },
    ],
  }
  const metadata = {
    origin,
    radius_m: radiusM,
    method:
      'Great-circle distance from the search centre. Counts mapped records inside the radius, including those outside the site.',
    sources: {
      ...DESTINATION_SOURCES,
      stops: 'City of Prince George bus stops matched by StopID to the BC Transit GTFS snapshot',
    },
    schedule:
      'Calls for the busiest weekday service ID per stop. Stops may share trips and have different service dates. Unknown calls are null.',
    ...destinationCounts(records, groups),
    matched_stops: stops && gtfs ? schedules.length : null,
    busiest_stop_calls: schedules.length ? Math.max(...schedules.map((s) => s.properties.weekday_calls!)) : null,
    city_stops: stops?.length ?? null,
    city_matched_stops: stops && gtfs ? matched : null,
  }
  return { ring, groups, points, metadata }
}
export type Services = NonNullable<ReturnType<typeof nearbyServices>>
