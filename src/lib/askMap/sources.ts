import { lineBetween, nearestOnLine } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { simplifyToBudget } from '@/lib/routeTools/edit'
import { boxAround, mergeAreas } from './shapes'
import type { Region } from './regions'
import type { Box, LayerId, ParkLevel, Place, Position, Route, RouteLeg, ReplySource } from './types'

/** The live public services the tools read. No keys; every one allows calls from a page. */
export interface SourceOptions {
  fetch: typeof fetch
  signal?: AbortSignal
}

/** A failure to say to the person as it is. */
export class AskError extends Error {}

export const SOURCES = {
  osm: { label: 'OpenStreetMap contributors', href: 'https://www.openstreetmap.org/copyright' },
  osrm: { label: 'OSRM routing', href: 'https://project-osrm.org/' },
  cpcad: {
    label: 'ECCC protected areas (CPCAD)',
    href: 'https://www.canada.ca/en/environment-climate-change/services/national-wildlife-areas/protected-conserved-areas-database.html',
  },
  padus: {
    label: 'USGS PAD-US',
    href: 'https://www.usgs.gov/programs/gap-analysis-project/science/pad-us-data-overview',
  },
  drivebc: { label: 'DriveBC', href: 'https://www.drivebc.ca/' },
  bcws: { label: 'BC Wildfire Service', href: 'https://wildfiresituation.nrs.gov.bc.ca/map' },
} satisfies Record<string, ReplySource>

async function getJson<T>(
  name: string,
  url: string,
  { fetch, signal }: SourceOptions,
  form?: URLSearchParams,
): Promise<T> {
  // One signal for the person's Stop and for a server that never answers.
  const controller = new AbortController()
  const abort = () => controller.abort(signal?.reason)
  signal?.throwIfAborted()
  signal?.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(abort, 30_000)
  let response: Response
  try {
    response = await fetch(url, { signal: controller.signal, ...(form && { method: 'POST', body: form }) })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new AskError(`${name} did not answer. Try again in a moment.`)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
  // OSRM explains a 400 (no road between the two) in its body.
  if (!response.ok && response.status !== 400)
    throw new AskError(`${name} answered with an error (${response.status}).`)
  return (await response.json()) as T
}

// ---------------------------------------------------------------- places (Nominatim)

interface NominatimResult {
  name: string
  lat: string
  lon: string
  addresstype?: string
  category?: string
  type?: string
  boundingbox: [string, string, string, string]
  address?: Record<string, string>
  extratags?: Record<string, string> | null
}

const NOMINATIM = 'https://nominatim.openstreetmap.org/search'
/** The public server asks for no more than one request a second. */
const NOMINATIM_GAP_MS = 1100
let nominatimFree = 0
const searches = new Map<string, NominatimResult[]>()

async function nominatim(params: Record<string, string>, options: SourceOptions): Promise<NominatimResult[]> {
  const query = new URLSearchParams({ format: 'jsonv2', 'accept-language': 'en', addressdetails: '1', ...params })
  const key = query.toString()
  const known = searches.get(key)
  if (known) return known
  const wait = nominatimFree - Date.now()
  nominatimFree = Math.max(Date.now(), nominatimFree) + NOMINATIM_GAP_MS
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
  options.signal?.throwIfAborted()
  const results = await getJson<NominatimResult[]>('The place search', `${NOMINATIM}?${key}`, options)
  if (!Array.isArray(results)) throw new AskError('The place search could not read that.')
  searches.set(key, results)
  return results
}

function toPlace(result: NominatimResult): Place {
  const [south, north, west, east] = result.boundingbox.map(Number)
  const region = result.address?.['ISO3166-2-lvl4']?.split('-')[1]
  return {
    name: result.name,
    label: region && region.length === 2 ? `${result.name}, ${region}` : result.name,
    position: [Number(result.lon), Number(result.lat)],
    box: [west, south, east, north],
    country: result.address?.country_code ?? '',
  }
}

/** A named place anywhere; `near` leans the search towards what the map shows, without holding it there. */
export async function findPlace(name: string, near: Position, options: SourceOptions): Promise<Place> {
  // Rounded, so a small pan does not ask again.
  const box = boxAround([Math.round(near[0]), Math.round(near[1])], 500)
  const results = await nominatim({ q: name, limit: '5', viewbox: box.map((v) => v.toFixed(1)).join(',') }, options)
  // "Vancouver" is the city, not the island or a county of the same name, unless that is what was asked for.
  const asked = name.split(',')[0].trim().toLowerCase()
  const score = (result: NominatimResult) =>
    (result.name.toLowerCase() === asked ? 2 : 0) +
    (/^(city|town|village|hamlet|municipality|suburb)$/.test(result.addresstype ?? '') ? 1 : 0)
  // The sort is stable: between equals the search's own order stands.
  const found = [...results].sort((x, y) => score(y) - score(x))[0]
  if (!found) throw new AskError(`I couldn't find “${name}” on OpenStreetMap. Try adding the province or state.`)
  return toPlace(found)
}

/** "downtown Vancouver" where OpenStreetMap maps a downtown, else the city itself. */
export async function findCentre(name: string, near: Position, options: SourceOptions): Promise<Place> {
  const city = name.replace(/^downtown\s+/i, '')
  const place = await findPlace(city, near, options)
  if (city === name) return place
  const [west, south, east, north] = place.box
  const results = await nominatim(
    { q: `downtown ${place.name}`, limit: '5', bounded: '1', viewbox: `${west},${north},${east},${south}` },
    options,
  )
  const downtown = results.find(
    (result) =>
      /^(suburb|neighbourhood|quarter|city_district|borough)$/.test(result.addresstype ?? '') &&
      /^(downtown|central|city cent)/i.test(result.name),
  )
  return downtown ? { ...place, position: toPlace(downtown).position, label: `downtown ${place.label}` } : place
}

/** The most the place search returns at once: a full list may have left nearer places out. */
export const NEARBY_LIMIT = 40

export interface NearbyPlace {
  name: string
  position: Position
  street?: string
  website?: string
}

/** Places of one kind inside a box, by OpenStreetMap's own words for them ("hotel", "fuel"). */
export async function findNearby(category: string, box: Box, options: SourceOptions): Promise<NearbyPlace[]> {
  const [west, south, east, north] = box.map((value) => value.toFixed(3))
  const results = await nominatim(
    {
      q: category,
      limit: String(NEARBY_LIMIT),
      bounded: '1',
      viewbox: `${west},${north},${east},${south}`,
      extratags: '1',
    },
    options,
  )
  return results
    .filter(({ name }) => name)
    .map((result) => ({
      name: result.name,
      position: [Number(result.lon), Number(result.lat)],
      street: result.address?.road,
      website: /^https?:\/\//.test(result.extratags?.website ?? '') ? result.extratags?.website : undefined,
    }))
}

// ---------------------------------------------------------------- roads (OSRM)

interface OsrmReply {
  code: string
  routes?: {
    distance: number
    duration: number
    geometry: GeoJSON.LineString
    legs: { distance: number; duration: number }[]
  }[]
  waypoints?: { location: Position }[]
}

/** The quickest drive through the places in order. */
export async function driveRoute(places: readonly Place[], options: SourceOptions): Promise<Route> {
  const stops = places.map(({ position }) => position.map((value) => value.toFixed(5)).join(',')).join(';')
  const reply = await getJson<OsrmReply>(
    'The routing server',
    `https://router.project-osrm.org/route/v1/driving/${stops}?overview=full&geometries=geojson`,
    options,
  )
  const found = reply.routes?.[0]
  if (!found)
    throw new AskError(
      `I couldn't find a road all the way from ${places[0].label} to ${places[places.length - 1].label}.`,
    )
  const line = found.geometry.coordinates as Position[]
  // The server returns one line; each stop is on it, so cut it there.
  const cuts = (reply.waypoints ?? []).slice(1, -1).map(({ location }) => nearestOnLine(location, line).along)
  const bounds = [0, ...cuts, Infinity]
  const legs = found.legs.map(
    (leg, index): RouteLeg => ({
      from: places[index],
      to: places[index + 1],
      metres: leg.distance,
      seconds: leg.duration,
      line: found.legs.length === 1 ? line : lineBetween(line, bounds[index], bounds[index + 1]),
    }),
  )
  return { legs, line, metres: found.distance, seconds: found.duration }
}

// ---------------------------------------------------------------- parks (CPCAD, PAD-US)

export interface Park {
  name: string
  hectares: number
  geometry: GeoJSON.Geometry
}

export type ParkArea = { region: Region } | { line: Position[]; metres: number } | { point: Position; metres: number }

const PARKS = {
  ca: {
    name: 'The protected areas service',
    url: 'https://maps-cartes.ec.gc.ca/arcgis/rest/services/CWS_SCF/CPCAD/MapServer/0/query',
    nameField: 'NAME_E',
    areaField: 'O_AREA_HA',
    hectares: 1,
    regionField: (code: string) => `LOC = ${code}`,
    where: {
      national: "TYPE_E IN ('National Park','National Park Reserve')",
      // Each province files its own: British Columbia by class, Quebec as "national", Saskatchewan by purpose.
      provincial:
        "(TYPE_E LIKE '%Provincial Park%' OR TYPE_E LIKE 'Quebec_s national park%' OR TYPE_E IN ('A - Park','B - Park','C - Park','Territorial Park','Natural Environment Park','Wilderness Park','Recreation Park'))",
    },
  },
  us: {
    name: 'The USGS parks service',
    url: 'https://services.arcgis.com/v01gqwM5QqNysAAi/arcgis/rest/services/Manager_Name_PADUS/FeatureServer/0/query',
    nameField: 'Unit_Nm',
    areaField: 'GIS_Acres',
    hectares: 0.404686,
    regionField: (code: string) => `State_Nm = '${code}'`,
    where: { national: "Des_Tp = 'NP'", provincial: "Des_Tp = 'SP' AND Unit_Nm LIKE '%State Park%'" },
  },
} as const

const SMALL = /^(of|and|the|in|on|at|for|de|du|des|la|le)$/i

/** "CHASM PARK [A.K.A. …]" as a person writes it. */
export function tidyParkName(raw: string): string {
  const name = raw
    .replace(/\s*[[(].*?[\])]/g, '')
    .replace(/\s+Of Canada\b/i, '')
    // The database has no glottal stop: Ts'il?os is Ts'ilʔos.
    .replace(/(\p{L})\?(?=\p{L})/gu, '$1ʔ')
    .replace(/\s+/g, ' ')
    .trim()
  const shouting = name === name.toUpperCase()
  return name
    .split(' ')
    .map((word, index) => {
      if (index && SMALL.test(word)) return word.toLowerCase()
      return shouting ? word.toLowerCase().replace(/(^|[-/.])\p{L}/gu, (letter) => letter.toUpperCase()) : word
    })
    .join(' ')
}

/** Parks in a region, near a point or beside a line: parts filed separately joined, largest first. */
export async function findParks(
  country: 'ca' | 'us',
  level: ParkLevel,
  area: ParkArea,
  options: SourceOptions,
): Promise<Park[]> {
  const source = PARKS[country]
  const region = 'region' in area ? area.region : null
  const form = new URLSearchParams({
    where: [source.where[level], ...(region?.code ? [source.regionField(region.code)] : [])].join(' AND '),
    outFields: `${source.nameField},${source.areaField}`,
    outSR: '4326',
    // A whole country's coastline needs far less detail than one park's.
    maxAllowableOffset: region ? (region.code ? '0.0015' : '0.03') : '0.0006',
    geometryPrecision: '4',
    orderByFields: `${source.areaField} DESC`,
    // The largest parks are the ones an answer can name; the count is asked for on its own.
    resultRecordCount: '60',
    f: 'geojson',
  })
  if (!('region' in area)) {
    const line = 'line' in area
    form.set('geometryType', line ? 'esriGeometryPolyline' : 'esriGeometryPoint')
    form.set(
      'geometry',
      line
        ? JSON.stringify({ paths: [simplifyToBudget(area.line, 200).map((p) => p.map((v) => +v.toFixed(4)))] })
        : area.point.join(','),
    )
    form.set('inSR', '4326')
    form.set('distance', String(area.metres))
    form.set('units', 'esriSRUnit_Meter')
    form.set('spatialRel', 'esriSpatialRelIntersects')
  }
  const reply = await getJson<Partial<GeoJSON.FeatureCollection>>(source.name, source.url, options, form)
  if (!reply.features) throw new AskError(`${source.name} could not answer that.`)
  const byName = new Map<string, { hectares: number; geometries: GeoJSON.Geometry[] }>()
  for (const { geometry, properties } of reply.features) {
    if (!geometry) continue
    const name = tidyParkName(String(properties?.[source.nameField] ?? ''))
    const park = byName.get(name) ?? { hectares: 0, geometries: [] }
    park.hectares += Number(properties?.[source.areaField] ?? 0) * source.hectares
    park.geometries.push(geometry)
    byName.set(name, park)
  }
  return [...byName]
    .map(([name, { hectares, geometries }]) => ({ name, hectares, geometry: mergeAreas(geometries) }))
    .sort((a, b) => b.hectares - a.hectares)
}

/** How many differently named parks a region has. */
export async function countParks(region: Region, level: ParkLevel, options: SourceOptions): Promise<number> {
  const source = PARKS[region.country]
  const form = new URLSearchParams({
    where: [source.where[level], ...(region.code ? [source.regionField(region.code)] : [])].join(' AND '),
    outFields: source.nameField,
    returnGeometry: 'false',
    returnDistinctValues: 'true',
    f: 'json',
  })
  const reply = await getJson<{ features?: { attributes: Record<string, string> }[] }>(
    source.name,
    source.url,
    options,
    form,
  )
  return new Set(reply.features?.map(({ attributes }) => tidyParkName(attributes[source.nameField]))).size
}

// ---------------------------------------------------------------- layers (DriveBC, BC Wildfire Service)

export interface LayerItem {
  id: string
  /** "Highway 97: utility work from Sowchea Road to Elm Street" in its two halves. */
  title: string
  detail: string
  major: boolean
  /** A planned start still ahead, as an ISO day. */
  starts?: string
  geometry: GeoJSON.Geometry
}

export const LAYERS: Record<
  LayerId,
  { label: string; colour: string; source: ReplySource; one: string; many: string }
> = {
  construction: {
    label: 'Construction',
    colour: '#f97316',
    source: SOURCES.drivebc,
    one: 'construction site',
    many: 'construction sites',
  },
  conditions: {
    label: 'Road conditions',
    colour: '#0ea5e9',
    source: SOURCES.drivebc,
    one: 'road condition report',
    many: 'road condition reports',
  },
  fires: {
    label: 'Wildfires',
    colour: '#ef4444',
    source: SOURCES.bcws,
    one: 'active wildfire',
    many: 'active wildfires',
  },
}

interface RoadEvent {
  id: string
  event_type: string
  severity: string
  description?: string
  roads?: { name?: string }[]
  schedule?: { intervals?: string[] }
  geography: GeoJSON.Geometry
}

/** DriveBC's text opens with what and where, then the schedule; the first sentence is the part to read out. */
function firstSentence(text: string): string {
  const end = text.search(/\.(\s|$)/)
  return (end > 0 ? text.slice(0, end) : text).trim()
}

async function roadEvents(type: string, options: SourceOptions, now: Date): Promise<LayerItem[]> {
  const items: LayerItem[] = []
  for (let offset = 0; offset < 2000; offset += 500) {
    const { events = [] } = await getJson<{ events?: RoadEvent[] }>(
      'DriveBC',
      `https://api.open511.gov.bc.ca/events?format=json&status=ACTIVE&event_type=${type}&limit=500&offset=${offset}`,
      options,
    )
    for (const event of events) {
      if (!event.geography) continue
      const start = event.schedule?.intervals?.[0]?.split('/')[0]
      const road = event.roads?.[0]?.name?.trim()
      items.push({
        id: event.id,
        title: !road || road === 'Other Roads' ? 'Local road' : road,
        // "from Highway 1, In Sicamous": the road is the title already.
        detail: firstSentence(event.description ?? '')
          .replace(`${road}, `, '')
          .replace(/\b(from|to|and|at) In /g, '$1 '),
        major: event.severity === 'MAJOR',
        starts: start && Date.parse(`${start}Z`) > now.getTime() ? start.slice(0, 10) : undefined,
        geometry: event.geography,
      })
    }
    if (events.length < 500) break
  }
  return items
}

async function activeFires(options: SourceOptions): Promise<LayerItem[]> {
  const query = new URLSearchParams({ where: "FIRE_STATUS <> 'Out'", outFields: '*', outSR: '4326', f: 'geojson' })
  const reply = await getJson<Partial<GeoJSON.FeatureCollection>>(
    'The wildfire service',
    `https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/BCWS_ActiveFires_PublicView/FeatureServer/0/query?${query}`,
    options,
  )
  if (!reply.features) throw new AskError('The wildfire service could not answer that.')
  return reply.features.map(({ geometry, properties }) => ({
    id: String(properties?.FIRE_NUMBER),
    title: `Fire ${properties?.FIRE_NUMBER}`,
    detail: [properties?.GEOGRAPHIC_DESCRIPTION, `${properties?.CURRENT_SIZE ?? '?'} ha`, properties?.FIRE_STATUS]
      .filter(Boolean)
      .join(', '),
    major: Number(properties?.CURRENT_SIZE) >= 100,
    geometry,
  }))
}

export function loadLayer(layer: LayerId, options: SourceOptions, now = new Date()): Promise<LayerItem[]> {
  if (layer === 'fires') return activeFires(options)
  return roadEvents(layer === 'construction' ? 'CONSTRUCTION' : 'ROAD_CONDITION', options, now)
}
