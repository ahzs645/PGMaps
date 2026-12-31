import { loadRestaurants, RESTAURANT_SOURCE_PATHS } from '@/maps/foodmap/restaurantData'
import { diningFacts } from '@/maps/foodmap/roulette'
import { joinStops, TRANSIT_ASSIGNMENTS_PATH, type StopFeed } from '@/maps/pgdata/transit/network'
import { routeColor, routeSortValue, stopCategory, transitStops } from '@/lib/mapApps/transitLegend'
import { AMENITY_COLOR, LAYER_IDS, getClassificationColor, getTrailColor } from '@/maps/parks/constants'
import { parseParks, parseTrails, parseAmenities, queryUrl } from '@/maps/parks/parkData'
import {
  TRANSIT_STOPS_PATH,
  GTFS_SUMMARY_PATH,
  parseGtfsSummary,
  parseTransitStops,
} from '@/maps/scorebuilder/lib/transitStops'
import { point, type Place } from '@/lib/mapApps/places'
import { type Reader } from './source'

export async function food({ signal, raw }: Reader): Promise<Place[]> {
  const rows = await loadRestaurants(raw, RESTAURANT_SOURCE_PATHS, signal)
  return rows.flatMap((r) => {
    const geometry = point(r.longitude, r.latitude)
    if (!geometry) return []
    const dining = diningFacts(r)
    return [
      {
        title: r.name,
        layer: 'Food',
        dining,
        facts: {
          facility: { address: r.address, category: r.establishment_type || r.facility_type },
          inspections: (r.inspections ?? []).map((i) => ({
            date: i.date || i.inspection_date || 'Date unknown',
            rating: i.hazard_rating,
            critical: i.critical_violations_count ?? null,
            other: i.non_critical_violations_count ?? null,
            findings: (i.violations ?? []).map((v) =>
              [v.code, v.description, v.observation, v.corrective_action].filter(Boolean).join(' · '),
            ),
          })),
        },
        geometry,
        color: '#c95614',
        detail: [
          r.address,
          r.establishment_type || r.facility_type,
          'Hazard rating · ' + dining.rating,
          ...(r.inspections?.length
            ? r.inspections.map((i) =>
                [
                  i.inspection_date || i.date || 'Date unknown',
                  i.hazard_rating,
                  i.critical_violations_count + ' critical',
                  i.non_critical_violations_count + ' other',
                ].join(' · '),
              )
            : ['No inspection on file']),
        ].filter(Boolean),
      },
    ]
  })
}

// City of Prince George OpenData_ParkData layer 3 types. SubType_TEXT can be null.
const amenityTypes: Record<number, string> = {
  1: 'Bag dispenser',
  2: 'Bench',
  3: 'Bike rack',
  4: 'Boat launch',
  5: 'Dock',
  6: 'Drinking water fountain',
  7: 'Fire pit',
  8: 'Lookout',
  9: 'Picnic table',
  10: 'Pet water fountain',
}
export async function parks({ json }: Reader): Promise<Place[]> {
  const load = (id: number) => json<GeoJSON.FeatureCollection>(queryUrl(id))
  const [parks, trails, amenities] = await Promise.all([
    load(LAYER_IDS.parks),
    load(LAYER_IDS.trails),
    load(LAYER_IDS.amenities),
  ])
  const types = new Map(
    amenities.features.map((f) => [f.properties?.OBJECTID ?? f.id, amenityTypes[f.properties?.SubType]]),
  )
  return [
    ...parseParks(parks).map((p) => ({
      title: p.name,
      layer: 'Parks',
      geometry: p.geometry,
      color: getClassificationColor(p.classification),
      legendLabel: p.classification ?? 'Other park',
      detail: [p.classification ?? 'Park', p.subType ?? ''].filter(Boolean),
    })),
    ...parseTrails(trails).map((t) => ({
      title: t.name,
      layer: 'Trails',
      geometry: { type: 'LineString' as const, coordinates: t.coordinates },
      color: getTrailColor(t.userClass),
      legendLabel: t.userClass ? t.userClass + ' Trail' : 'Other trail',
      detail: [
        t.parkName ?? '',
        t.userClass ?? '',
        t.surfaceClass ?? '',
        t.surfaceMaterial ?? '',
        t.winterMaintenance ? 'Winter maintenance' : '',
      ].filter(Boolean),
    })),
    ...parseAmenities(amenities).map((a) => ({
      title: a.type || types.get(a.id) || 'Park amenity',
      layer: 'Amenities',
      color: AMENITY_COLOR,
      geometry: point(a.longitude, a.latitude),
      detail: [...new Set([a.parkName ?? '', a.location ?? ''].filter(Boolean))],
    })),
  ]
}

export async function transitRoutes(r: Reader): Promise<Place[]> {
  const lines = await r.geo('/data/transit/prince_george_gtfs_routes.geojson')
  return lines.map(({ geometry, properties: p }) => ({
    title: [p!.routeShortName, p!.routeLongName].join(' · '),
    layer: 'Routes',
    facts: { route: String(p!.routeId), routeShortName: String(p!.routeShortName) },
    color: routeColor(String(p!.routeShortName), p!.routeColor || '#703ac4'),
    legendLabel: [p!.routeShortName, p!.routeLongName].filter(Boolean).join(' '),
    legendOrder: routeSortValue(String(p!.routeShortName)),
    geometry,
    detail: [...(p!.headsigns ?? [])],
  }))
}

export async function transit(r: Reader, routes = true): Promise<Place[]> {
  const [stops, summary, lines, assignments] = await Promise.all([
    r.json<GeoJSON.FeatureCollection>(TRANSIT_STOPS_PATH),
    r.json(GTFS_SUMMARY_PATH).catch(() => null),
    routes ? transitRoutes(r) : [],
    routes ? r.json<StopFeed>(TRANSIT_ASSIGNMENTS_PATH).catch(() => null) : null,
  ])
  const city = parseTransitStops(stops, parseGtfsSummary(summary))
  const network = joinStops(city, assignments)
  return [
    ...lines,
    ...network.stops.map((s) => {
      const category = transitStops[s.exchange && routes ? 'shelter' : s.city ? stopCategory(s.city) : 'other']
      const trips = s.trips ?? s.city?.weekdayTrips
      return {
        title: s.name,
        layer: 'Stops',
        facts: routes
          ? {
              stop: s.id,
              stopRoutes: s.routes,
              exchange: s.exchange,
              stopCity: s.city
                ? { status: s.city.status, hasShelter: s.city.hasShelter, accessible: s.city.accessible }
                : undefined,
            }
          : { stop: s.id },
        color: category.color,
        legendLabel: category.label,
        geometry: point(s.longitude, s.latitude),
        detail: [
          'Stop ' + s.id,
          s.city?.status === 'ACT' ? 'Active stop' : (s.city?.status ?? ''),
          s.city?.hasShelter || s.exchange ? 'Shelter or exchange' : '',
          s.city?.accessible ? 'Accessibility indicator present · verify conditions' : '',
          trips ? trips + ' scheduled weekday trips' : '',
        ].filter(Boolean),
      }
    }),
  ]
}

export async function explorer(r: Reader) {
  const results = await Promise.allSettled([food(r), parks(r), transit(r, false)])
  const places = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
  const missing = results.flatMap((result, i) =>
    result.status === 'rejected' ? [['Food', 'Parks and trails', 'Transit'][i]] : [],
  )
  if (!places.length && missing.length) throw Error('Local datasets could not be loaded.')
  return { places, note: missing.length ? 'Unavailable · ' + missing.join(', ') : undefined }
}
