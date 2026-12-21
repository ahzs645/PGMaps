import type { TransitStop } from '@/maps/scorebuilder/lib/transitStops'
import type { Point, RouteInput } from '../lib/transitiveBundling'

export const TRANSIT_ASSIGNMENTS_PATH = '/data/walkability/source/data/supplemental/bc_transit_pg_stops.geojson'

// Legend order and colours follow the Prince George system map. The same
// regional feed includes 162 (Smithers–Burns Lake), which does not serve PG.
export const GUIDE = [
  ['1', 'Heritage via Rainbow', '#005498'],
  ['11', 'Heritage', '#ed89b0'],
  ['10', 'Spruceland / Downtown', '#79b82a'],
  ['5', 'Victoria / 5th', '#f38b13'],
  ['55', '5th / Victoria', '#08a7da'],
  ['12', 'Parkridge', '#48206e'],
  ['15', 'Downtown / UNBC', '#e50080'],
  ['16', 'College Heights / UNBC', '#00aba7'],
  ['19', 'Westgate / UNBC', '#b777af'],
  ['46', 'Queensway', '#8a1036'],
  ['47', 'Reverse Queensway', '#00a44f'],
  ['88', 'Westgate', '#ffbf00'],
  ['89', 'Hart', '#0072ae'],
  ['91', 'Spruceland / Hart', '#a13a9d'],
  ['96', 'Shas Ti Kelly Rd via N. Nechako', '#a4bd2a'],
  ['97', 'Shas Ti Kelly Rd via John Hart Hwy', '#49742a'],
  ['161', 'Prince George / Burns Lake', '#00843d'],
].map(([id, name, color]) => ({
  id,
  name,
  color,
  ink: ['11', '10', '5', '55', '16', '19', '47', '88', '96'].includes(id) ? '#101821' : '#ffffff',
}))

export const byId = new Map(GUIDE.map((r) => [r.id, r]))
// Exchange letters on the system map and the rider's guide bay plans.
export const exchangeLetters: Record<string, string> = {
  Downtown: 'A',
  Spruceland: 'C',
  'Pine Centre': 'H',
  Westgate: 'J',
  UNBC: 'N',
  Nicholson: 'O',
  Hart: 'V',
}
export type RouteFeed = GeoJSON.FeatureCollection<GeoJSON.LineString, { routeShortName: string }>
export type StopFeed = GeoJSON.FeatureCollection<
  GeoJSON.Point,
  { stop_id: string; stop_name: string; routes: string; trips_per_busiest_weekday: number }
>

export type Stop = Pick<TransitStop, 'id' | 'name' | 'longitude' | 'latitude'> & {
  routes: string[]
  city?: TransitStop
  trips?: number
  exchange?: string
}
export interface Exchange {
  name: string
  latitude: number
  longitude: number
  stops: Stop[]
  routes: string[]
}
export type Place = Stop | Exchange

export function readRoutes(feed: RouteFeed | null): RouteInput[] {
  return (feed?.features ?? []).flatMap(({ properties, geometry }) => {
    const id = properties?.routeShortName
    if (
      !byId.has(id) ||
      geometry?.type !== 'LineString' ||
      geometry.coordinates.length < 2 ||
      !geometry.coordinates.every(
        ([x, y]) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 180 && Math.abs(y) <= 90,
      )
    )
      return []
    return [{ id, coordinates: geometry.coordinates as Point[] }]
  })
}

function exchangeName(name: string) {
  return name.match(/^(.+?) Exch(?:ange)?(?: Bay [A-Z])?$/i)?.[1]
}

export type StopInventory = Pick<TransitStop, 'status' | 'hasShelter' | 'accessible'>
type FilterStop = { city?: StopInventory; exchange?: string; routes: readonly string[] }

export const STOP_FILTERS = [
  { value: 'all', label: 'All stops' },
  { value: 'active', label: 'Active city stops' },
  { value: 'shelter', label: 'Shelters and exchanges' },
  { value: 'accessible', label: 'Accessible city stops' },
]

/** An exchange counts as shelter. An accessibility flag may also be true
 * for a sheltered stop, so it must not be inferred from its marker colour. */
export function matchesTransitStop(
  stop: FilterStop,
  hidden: ReadonlySet<string>,
  focus: string | null,
  filter: string,
  categories: ReadonlySet<string>,
) {
  if (hidden.size && !stop.routes.some((id) => !hidden.has(id))) return false
  if (focus && !stop.routes.includes(focus)) return false
  if (filter === 'active' && stop.city?.status !== 'ACT') return false
  if (filter === 'shelter' && stopKind(stop) !== 'shelter') return false
  if (filter === 'accessible' && !stop.city?.accessible) return false
  return !categories.has(stopKind(stop))
}

export function stopKind(stop: Pick<FilterStop, 'city' | 'exchange'>) {
  if (stop.exchange || stop.city?.hasShelter) return 'shelter'
  return stop.city?.accessible ? 'accessible' : 'other'
}

export function describe(stop: Stop) {
  const type = stop.exchange
    ? 'Exchange'
    : stop.city?.hasShelter
      ? 'Shelter'
      : stop.city?.subtype === 5
        ? 'HandyDART'
        : 'Bus stop'
  return [
    type,
    stop.city?.accessible ? 'Accessible flag' : null,
    stop.city?.status === 'RMV' ? 'Removed from city inventory' : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

// Keep missing inventory fields unknown. A regional GTFS stop has no city
// amenity record, and a city-only stop has no confirmed route membership.
export function joinStops(city: TransitStop[], feed: StopFeed | null) {
  const stops = new Map<string, Stop>()
  for (const item of city) {
    const { id, name, latitude, longitude } = item
    stops.set(id, { id, name, latitude, longitude, city: item, routes: [], exchange: exchangeName(name) })
  }
  for (const { properties: p, geometry } of feed?.features ?? []) {
    if (!p?.stop_id || geometry?.type !== 'Point') continue
    const [longitude, latitude] = geometry.coordinates
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) continue
    const ids = new Set(
      String(p.routes ?? '')
        .split(',')
        .map((id) => id.trim()),
    )
    const routes = GUIDE.filter((r) => ids.has(r.id)).map((r) => r.id)
    if (!routes.length) continue
    const id = String(p.stop_id)
    const name = (p.stop_name || id).replace(' Exch ', ' Exchange ')
    stops.set(id, {
      id,
      name,
      longitude,
      latitude,
      routes,
      city: stops.get(id)?.city,
      trips: p.trips_per_busiest_weekday,
      exchange: exchangeName(name),
    })
  }
  const rows = [...stops.values()]
  return { stops: rows, exchanges: groupExchanges(rows) }
}

export function groupExchanges(stops: Stop[]) {
  const groups = new Map<string, Stop[]>()
  for (const stop of stops) {
    if (!stop.exchange) continue
    if (!groups.has(stop.exchange)) groups.set(stop.exchange, [])
    groups.get(stop.exchange)!.push(stop)
  }
  const exchanges: Exchange[] = Array.from(groups, ([name, bays]) => ({
    name,
    stops: bays.sort((a, b) => a.name.localeCompare(b.name)),
    routes: GUIDE.filter((r) => bays.some((b) => b.routes.includes(r.id))).map((r) => r.id),
    longitude: bays.reduce((sum, s) => sum + s.longitude, 0) / bays.length,
    latitude: bays.reduce((sum, s) => sum + s.latitude, 0) / bays.length,
  })).sort((a, b) => a.name.localeCompare(b.name))
  return exchanges
}
