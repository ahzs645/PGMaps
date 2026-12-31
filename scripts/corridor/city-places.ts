/**
 * After compiling downtown.json, run node --import tsx scripts/corridor/city-places.ts.
 * Uses local bcdatamapper snapshots and a dated BC Transit extract. See city/amenities/README.md for source layers and terms.
 * Contains information licensed under the Open Government License – City of Prince George.
 */
import { createHash } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { bboxClip, pointOnFeature } from '@turf/turf'
import { interiorPoint } from '@pgmaps/geo-toolkit/calculations/label-points'
import { unzipSync, strFromU8 } from 'fflate'
import Papa from 'papaparse'
import type { BBox, FeatureCollection, LineString, MultiLineString, Point, Polygon, Position } from 'geojson'
import proj4 from 'proj4'
import { createDataSourceResolver } from '../lib/data-source-path.mjs'
import { pointInRings } from '../../src/lib/geo/pointInRing'
import {
  AMENITIES,
  withAmenities,
  type AmenityKind,
  type AmenitySheet,
  type Bikeway,
} from '../../src/pages/dev-corridor/city/amenities'
import { fromGeo, toGeo } from '../../src/pages/dev-corridor/city/cityModel'
import type { CityData, XY } from '../../src/pages/dev-corridor/city/sceneData'

const root = resolve(import.meta.dirname, '../..')
const dataPath = createDataSourceResolver(root)
const cityDir = join(root, 'vendor/bcdatamapper/datascrapers/corridor/output/city-8km')
// The lots and stops are inputs of this script alone, so they stay beside its tests.
const inputs = join(root, 'src/pages/dev-corridor/city/amenities')
const json = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8'))
const city = json<CityData>(join(cityDir, 'downtown.json'))
const { origin, bounds, asOf } = city
const [west, north, east, south] = bounds
const inside = ([x, z]: XY) => x >= west && z >= north && x <= east && z <= south
const sheet: AmenitySheet = { origin, bounds, asOf, places: [], bikeways: [] }
const pg = <T extends Point | Polygon | LineString | MultiLineString>(layer: string) =>
  json<FeatureCollection<T, Record<string, unknown>>>(dataPath('citypg/' + layer + '.geojson')).features.filter(
    (f) => f.properties.LifeCycleStatus === 'ACT',
  )

function local([lon, lat]: Position, precision = 2): XY {
  const [x, z] = fromGeo([lon, lat], origin)
  return [Number(x.toFixed(precision)), Number(z.toFixed(precision))]
}
function clean(value: unknown) {
  const name = String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
  return /^(<null>|null|none|unknown)$/i.test(name) ? '' : name
}
const yesNo = (value: unknown) => (value === 1 ? 'Yes' : value === 0 ? 'No' : 'Unknown')
const details = (values: Record<string, unknown>) =>
  Object.entries(values).map(([field, value]): [string, string] => [field, clean(value) || 'Unknown'])
const labelCounts = new Map<string, number>()
function add(amenity: AmenityKind, site: string, at: XY, values: Record<string, unknown> = {}) {
  const label = [AMENITIES[amenity].label, site].filter(Boolean).join(' · ')
  const count = (labelCounts.get(label) ?? 0) + 1
  labelCounts.set(label, count)
  const name = count === 1 ? label : label + ' (' + count + ')'
  sheet.places.push({ amenity, name, at, facts: details(values) })
}

// Codes are the City's domains for Parks/FeatureServer/4 and /19.
const outdoor: Record<number, AmenityKind> = { 3: 'bikeRack', 4: 'launch', 6: 'fountain', 8: 'lookout' }
const facilities: Record<number, AmenityKind> = { 5: 'gazebo', 9: 'outhouse', 11: 'shelter', 13: 'washroom' }
for (const f of [...pg<Point>('parks_site_amenities'), ...pg<Polygon>('parks_facilities')]) {
  const p = f.properties
  const isPoint = f.geometry.type === 'Point'
  const type = (isPoint ? outdoor : facilities)[Number(p.SubType)]
  if (!type) continue
  const at = local(f.geometry.type === 'Point' ? f.geometry.coordinates : pointOnFeature(f).geometry.coordinates)
  if (!inside(at)) continue
  const park = clean(p.Location) || clean(city.parks.find((park) => pointInRings(...at, park.rings))?.name)
  const site = park
    .replace("Lheidli T'enneh", 'Lheidli T’enneh')
    .replace('Quebec Sy', 'Quebec St')
    .replace(/: /g, ' · ')
  add(type, site, at, isPoint ? { Location: site } : { Location: site, 'Marked accessible': yesNo(p.Accessibility) })
}

// Only public junction names and positions. The PG access model supplies the source CRS.
const {
  inputs: { signals },
} = json<{ inputs: { signals: { path: string; projection: string } } }>(
  join(root, 'scripts/city-access/cities/prince-george.json'),
)
type Junction = { attributes: Record<string, unknown>; geometry: { x: number; y: number } }
const signalFile = signals.path.replace(/^vendor:/, 'vendor/bcdatamapper/datascrapers/')
for (const {
  attributes: p,
  geometry: { x, y },
} of json<Junction[]>(join(root, signalFile))) {
  if (p.LifeCycleStatus !== 'ACT' || p.Signalled !== 1) continue
  const at = local(proj4(signals.projection, 'WGS84', [x, y]))
  if (inside(at)) add('signal', [clean(p.StreetName1), clean(p.StreetName2)].join(' & '), at)
}

// Use the pinned source even on a checkout where public/data hasn't been materialized.
const evDir = join(root, 'vendor/bcdatamapper/datascrapers/ev-charging/output')
const inventory = json<{ generatedAt: string }>(join(evDir, 'manifest.json')).generatedAt.slice(0, 10)
const stations = join(evDir, 'stations.geojson')
for (const { properties: p, geometry } of json<FeatureCollection<Point, Record<string, unknown>>>(stations).features) {
  if (p.province !== 'BC' || p.status !== 'E' || p.access !== 'public') continue
  const at = local(geometry.coordinates)
  if (!inside(at)) continue
  add('charging', clean(p.name), at, {
    Network: p.network,
    Connectors: Array.isArray(p.connectors) ? p.connectors.join(', ') : null,
    'Level 2 ports': p.level2,
    'DC fast ports': p.dcFast,
    'Record updated': clean(p.updatedAt).slice(0, 10),
    'Inventory date': inventory,
  })
}

// Public register facts checked 2026-12-29. Use unique, exact civic labels only.
// The school house is marked at its host parcel. Knox uses the named building.
const heritage: [string, string, string?][] = [
  ['George Buchan House', '2755 Hammond Ave'],
  ['John Nielsen House', '2280 McBride Cres'],
  ['Pitman House', '2387 McBride Cres'],
  ['Taylor House', '1872 10th Ave'],
  ['House by Alan Greenwell', '2299 Laurier Cres'],
  ['Sixth Avenue Liquor Store façades', '1188 6th Ave', 'South and west façades · Bylaw 4894'],
  ['Federal Government Building (Old Post Office)', '1294 3rd Ave', 'Bylaw 5538'],
  ['Hilliard Clare Masonic Hall', '480 Vancouver St'],
  ['Professional Building', '1705 3rd Ave'],
  ['South Fort George School House', '755 20th Ave', 'Next to The Exploration Place'],
  ['Knox United Church and Performance Centre', 'Knox United Church'],
]
for (const [name, site, scope] of heritage) {
  const building = site === 'Knox United Church'
  const rows = (building ? city.buildings : city.addresses).filter((row) => row.name === site)
  if (rows.length !== 1) throw Error('Review the heritage location for ' + name)
  add('heritage', name, rows[0].at, {
    Marker: building ? 'Named building' : 'Civic parcel label',
    ...(scope ? { Site: scope } : {}),
  })
}

// The City guide lists these facilities by name. Leave out staff sites, unnamed lots,
// and locations without an unambiguous match. Prices are dated editorial facts.
const checked = { 'Guide checked': '2026-12-29' }
const dayParking = {
  Hourly: '$1.50',
  'Day pass': '$8',
  Free: 'Weekdays after 5 pm, weekends and statutory holidays',
}
const parkades: Record<string, Record<string, string>> = {
  '2nd Ave Parkade': { Monthly: '$85' },
  '5th Ave Parkade': { Monthly: '$121 covered · $83 rooftop' },
  'Plaza Parkade': { ...dayParking, Monthly: '$95 covered · $66 rooftop' },
  'George St Parkade': { Monthly: '$123 market rate stalls' },
}
for (const [name, fees] of Object.entries(parkades)) {
  const matches = city.places.filter((p) => p.kind === 'civic' && p.name === name)
  if (matches.length !== 1) throw Error('Review the parking facility match for ' + name)
  sheet.places.push({ amenity: 'parkade', name, at: matches[0].at, facts: details({ ...fees, ...checked }) })
}
const lots: [string, string, Record<string, string>][] = [
  ['Columbus Lot: Paid Parking Lot', 'Columbus', { ...dayParking, Monthly: '$75' }],
  ['Royal Lot: Paid Parking Lot', 'Royal', { ...dayParking, Monthly: '$121' }],
  ['Earl Brown Lot: Paid Parking Lot', 'Earl Brown', { Monthly: '$121' }],
  ['City Hall: Parking Lot', 'City Hall', { Free: dayParking.Free }],
  [
    'Bob Harkins Library: Parking Lot',
    'Downtown Public Library',
    { Patrons: 'Register your plate weekdays 7 am–5 pm', Visitors: 'Hourly pay parking' },
  ],
  ['Canfor Leisure Pool', 'Canfor Leisure Pool', { Access: 'Accessible and senior parking · drop-off and pickup' }],
]
const parkingFile = join(inputs, 'parking-lots.json')
type Lot = { site: string; rings: Position[][] }
async function refreshParking(): Promise<Lot[]> {
  const url = new URL(
    'https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services/OpenData_RoadTraffic/FeatureServer/11/query',
  )
  const names = lots.map(([site]) => "'" + site.replaceAll("'", "''") + "'").join(',')
  url.search = new URLSearchParams({
    f: 'geojson',
    where: "LifeCycleStatus = 'ACT' AND Location IN (" + names + ')',
    outFields: 'Location',
    outSR: '4326',
    geometryPrecision: '7',
    returnZ: 'false',
  }).toString()
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) })
  if (!response.ok) throw Error('Parking lot query HTTP ' + response.status)
  const source: FeatureCollection<Polygon, { Location: string }> = await response.json()
  if (source.features?.length !== lots.length) throw Error('Review the City parking lot layer.')
  return source.features
    .map(({ properties, geometry }) => {
      if (geometry.type !== 'Polygon') throw Error('Expected a parking lot polygon.')
      return { site: properties.Location, rings: geometry.coordinates }
    })
    .sort((a, b) => a.site.localeCompare(b.site, 'en'))
}
const refresh = process.argv.includes('--refresh-parking')
if (refresh && process.argv.includes('--check')) throw Error('Refresh parking separately from the offline check.')
const polygons = refresh ? await refreshParking() : json<Lot[]>(parkingFile)
for (const [site, label, facts] of lots) {
  const found = polygons.filter((row) => row.site === site)
  if (found.length !== 1) throw Error('Review the parking lot match for ' + site)
  const coordinates = found[0].rings.map((ring) => ring.map((p) => local(p)))
  const point = interiorPoint({ type: 'Polygon', coordinates })
  if (!point || !inside(point) || !pointInRings(...point, coordinates))
    throw Error('Invalid parking marker for ' + site)
  add('parking', label, [Number(point[0].toFixed(2)), Number(point[1].toFixed(2))], { ...facts, ...checked })
}

// A static schedule is a union of stops with scheduled passenger service on at
// least one day in this feed. The compact extract keeps default builds offline.
const transitFile = join(inputs, 'transit-schedule.json')
const gtfsSource = 'https://bct.tmix.se/Tmix.Cap.TdExport.WebApi/gtfs/?operatorIds=22'
const transit = pg<Point>('transit_bus_stops').filter(
  (f) => inside(local(f.geometry.coordinates)) && clean(f.properties.StopName),
)
const ids = new Set(transit.map((f) => clean(f.properties.StopID)))
if (ids.size !== transit.length || ids.has('')) throw Error('Review City transit stop IDs.')

type Stop = { lon: number; lat: number; routes: string[] }
/** Active City stops that BC Transit's feed does not have, checked on 31 December 2026. */
const UNSERVED = ['105442', '105444', '180044']
function extractTransit(file: string) {
  const raw = readFileSync(file)
  const tables = ['feed_info', 'calendar', 'calendar_dates', 'stops', 'routes', 'trips', 'stop_times']
  const archive = unzipSync(raw, { filter: ({ name }) => tables.some((t) => name === t + '.txt') })
  function rows(name: string) {
    const csv = Papa.parse<Record<string, string>>(strFromU8(archive[name + '.txt']), {
      header: true,
      skipEmptyLines: true,
    })
    if (csv.errors.length || !csv.data.length) throw Error('Review BC Transit ' + name)
    return csv.data
  }
  function byId(table: string, key: string) {
    const entries = rows(table)
    const index = new Map(entries.map((r) => [r[key], r]))
    if (index.size !== entries.length || entries.some((r) => !r[key])) throw Error('Review BC Transit ' + key)
    return index
  }
  function date(value: string) {
    const iso = value.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')
    if (!/^\d{8}$/.test(value) || new Date(iso).toISOString().slice(0, 10) !== iso)
      throw Error('Invalid BC Transit date.')
    return iso
  }
  const [feed] = rows('feed_info')
  const first = date(feed.feed_start_date)
  const last = date(feed.feed_end_date)
  // Prince George enumerates service days explicitly. Do not silently accept a
  // move to weekly rules, where calendar_dates would change their meaning.
  if (archive['calendar.txt'] || first > last) throw Error('Review BC Transit calendar.')
  const service = new Set<string>()
  for (const row of rows('calendar_dates')) {
    if (row.exception_type !== '1') throw Error('Review BC Transit calendar exceptions.')
    const day = date(row.date)
    if (day >= first && day <= last) service.add(row.service_id)
  }
  const routes = byId('routes', 'route_id')
  const stations = byId('stops', 'stop_id')
  const trips = byId('trips', 'trip_id')
  const names: Record<string, string> = {}
  const served = new Map<string, Set<string>>()
  for (const { stop_id, trip_id, pickup_type, drop_off_type } of rows('stop_times')) {
    if (!ids.has(stop_id) || (pickup_type === '1' && drop_off_type === '1')) continue
    const trip = trips.get(trip_id)
    if (!trip) throw Error('Review BC Transit trip ' + trip_id)
    if (!service.has(trip.service_id)) continue
    const route = routes.get(trip.route_id)
    const number = route?.route_short_name
    const title = route?.route_long_name?.replace(/\s+/g, ' ').trim()
    if (!number || !title || (names[number] && names[number] !== title)) {
      throw Error('Review BC Transit route ' + trip.route_id)
    }
    names[number] = title
    const serving = served.get(stop_id) ?? new Set<string>()
    serving.add(number)
    served.set(stop_id, serving)
  }
  const stops: Record<string, Stop> = {}
  const unserved: string[] = []
  for (const id of ids) {
    if (UNSERVED.includes(id) && !stations.has(id)) {
      unserved.push(id)
      continue
    }
    const row = stations.get(id)
    const numbers = served.get(id)
    if (!row || !numbers) throw Error('Review City stop without scheduled service ' + id)
    stops[id] = {
      lon: Number(row.stop_lon),
      lat: Number(row.stop_lat),
      routes: [...numbers].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
    }
  }
  return {
    source: gtfsSource,
    sha256: createHash('sha256').update(raw).digest('hex'),
    version: feed.feed_version,
    first,
    last,
    names,
    stops,
    unserved: unserved.sort(),
  }
}
const gtfsArg = process.argv.indexOf('--transit-gtfs')
if (gtfsArg >= 0 && !process.argv[gtfsArg + 1]) throw Error('Pass a BC Transit ZIP after --transit-gtfs.')
const gtfs =
  gtfsArg >= 0 ? extractTransit(process.argv[gtfsArg + 1]) : json<ReturnType<typeof extractTransit>>(transitFile)
if (gtfs.source !== gtfsSource || Object.keys(gtfs.stops).length + gtfs.unserved.length !== ids.size)
  throw Error('Review BC Transit coverage.')
function stopRoutes(id: string, at: XY): Record<string, string> {
  if (gtfs.unserved.includes(id)) return { Schedule: 'Not in the BC Transit timetable' }
  const stop = gtfs.stops[id]
  if (!stop?.routes.length || stop.routes.some((n) => !gtfs.names[n])) throw Error('Review BC Transit stop ' + id)
  const [x, z] = local([stop.lon, stop.lat])
  const distance = Math.round(Math.hypot(at[0] - x, at[1] - z))
  if (!Number.isFinite(distance)) throw Error('Review BC Transit coordinates for ' + id)
  return {
    Schedule: gtfs.first + ' to ' + gtfs.last,
    ...Object.fromEntries(stop.routes.map((n) => ['Route ' + n, gtfs.names[n]])),
    ...(distance > 25 ? { 'Location check': 'Schedule point differs by ' + distance + ' m' } : {}),
  }
}

// The base sheet includes these markers. Repeated art records at the same point share details.
for (const [amenity, features, field] of [
  ['art', pg<Point>('parks_public_art'), 'Title'],
  ['transit', transit, 'StopName'],
] as const) {
  const matches = new Map<string, string>()
  for (const { properties: p, geometry } of features) {
    const name = clean(p[field])
    const at = local(geometry.coordinates)
    if (!inside(at) || !name) continue
    const values: Record<string, unknown> =
      amenity === 'art'
        ? { Artist: p.Artist, Year: p.Year, Material: p.Material, Location: p.Location }
        : {
            'Stop ID': p.StopID,
            ...stopRoutes(clean(p.StopID), at),
            Bench: yesNo(p.Bench),
            Sidewalk: yesNo(p.Sidewalk),
            'Marked accessible': yesNo(p.Accessible),
          }
    const facts = details(values)
    const key = JSON.stringify([name, at])
    if (matches.has(key)) {
      if (matches.get(key) !== JSON.stringify(facts)) throw Error('Ambiguous details for ' + name)
      continue
    }
    matches.set(key, JSON.stringify(facts))
    sheet.places.push({ amenity, name, at, facts })
  }
}

// Clip in WGS84 before rounding, preserving separate pieces where a route re-enters the sheet.
const [minLon, maxLat] = toGeo([west, north], origin)
const [maxLon, minLat] = toGeo([east, south], origin)
const box: BBox = [minLon, minLat, maxLon, maxLat]
const types: Record<number, Bikeway['kind']> = { 1: 'lane', 3: 'shoulder', 4: 'shared' }
for (const layer of ['cycle_network', 'connectors']) {
  for (const feature of pg<LineString | MultiLineString>('active_transportation_' + layer)) {
    const clipped = bboxClip(feature, box).geometry
    const parts =
      clipped.type === 'LineString'
        ? [clipped.coordinates]
        : clipped.type === 'MultiLineString'
          ? clipped.coordinates
          : []
    for (const part of parts) {
      const path = part
        .map((v) => local(v, 1))
        .filter(([x, z], i, all) => !i || x !== all[i - 1][0] || z !== all[i - 1][1])
      if (path.length < 2) continue
      const kind = layer === 'connectors' ? 'connector' : types[Number(feature.properties.NetworkType)]
      if (!kind) throw Error('Unknown cycle network type in the downtown frame.')
      sheet.bikeways.push({ kind, path })
    }
  }
}

const enriched = withAmenities(city, sheet)
for (const type of Object.keys(AMENITIES)) {
  if (!sheet.places.some((p) => p.amenity === type)) throw Error('Review missing downtown amenities of type ' + type)
}
const file = join(cityDir, 'amenities/places.json')
function output(path: string, payload: unknown) {
  const content = JSON.stringify(payload) + '\n'
  if (process.argv.includes('--check')) {
    if (readFileSync(path, 'utf8') !== content) throw Error('Regenerate ' + path + ' for this edition.')
  } else {
    writeFileSync(path + '.tmp', content)
    renameSync(path + '.tmp', path)
  }
}
if (refresh) output(parkingFile, polygons)
if (gtfsArg >= 0) output(transitFile, gtfs)
output(file, sheet)
console.log(enriched.places.length - city.places.length, 'new places,', sheet.bikeways.length, 'cycle network segments')
