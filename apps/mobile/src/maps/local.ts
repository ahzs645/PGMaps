import { loadRestaurants, RESTAURANT_SOURCE_PATHS } from '@/maps/foodmap/restaurantData'
import { diningFacts } from '@/maps/foodmap/roulette'
import { routeColor, routeSortValue, stopCategory, transitStops } from '@/lib/mapApps/transitLegend'
import { LAYER_IDS, getClassificationColor, getTrailColor } from '@/maps/parks/constants'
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
      color: '#198342',
      geometry: point(a.longitude, a.latitude),
      detail: [...new Set([a.parkName ?? '', a.location ?? ''].filter(Boolean))],
    })),
  ]
}

export async function transit(r: Reader, routes = true): Promise<Place[]> {
  const [stops, summary, lines] = await Promise.all([
    r.json<GeoJSON.FeatureCollection>(TRANSIT_STOPS_PATH),
    r.json(GTFS_SUMMARY_PATH).catch(() => null),
    routes ? r.geo('/data/transit/prince_george_gtfs_routes.geojson') : [],
  ])
  return [
    ...lines.map(({ geometry, properties: p }) => ({
      title: [p!.routeShortName, p!.routeLongName].join(' · '),
      layer: 'Routes',
      facts: { route: String(p!.routeId) },
      color: routeColor(String(p!.routeShortName), p!.routeColor || '#703ac4'),
      legendLabel: [p!.routeShortName, p!.routeLongName].filter(Boolean).join(' '),
      legendOrder: routeSortValue(String(p!.routeShortName)),
      geometry,
      detail: [...(p!.headsigns ?? [])],
    })),
    ...parseTransitStops(stops, parseGtfsSummary(summary)).map((s) => ({
      title: s.name,
      layer: 'Stops',
      facts: { stop: s.id },
      color: transitStops[stopCategory(s)].color,
      legendLabel: transitStops[stopCategory(s)].label,
      geometry: point(s.longitude, s.latitude),
      detail: [
        'Stop ' + s.id,
        s.status === 'ACT' ? 'Active stop' : s.status,
        s.hasShelter ? 'Shelter or exchange' : '',
        s.accessible ? 'Accessibility indicator present · verify conditions' : '',
        s.weekdayTrips ? s.weekdayTrips + ' scheduled weekday trips' : '',
      ].filter(Boolean),
    })),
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
