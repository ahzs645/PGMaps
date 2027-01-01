/** Compile the matching BC Transit Prince George static GTFS ZIP offline.
 * node --import tsx scripts/corridor/city-departures.ts /path/to/feed.zip [--check]
 * Keep the City stop IDs and feed edition in sync with city-places.ts.
 */
import { createHash } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { bboxClip } from '@turf/turf'
import { timeZoneOffsetMs, zonedTime } from '@pgmaps/geo-toolkit/calculations/astronomy'
import { strFromU8, unzipSync } from 'fflate'
import Papa from 'papaparse'
import { checkedSchedule, pgOffsetMinutes, type CallRow } from '../../src/pages/dev-corridor/city/departures'
import { fromGeo } from '../../src/pages/dev-corridor/city/cityModel'
import type { XY } from '../../src/pages/dev-corridor/city/sceneData'
import { pgDay, PG_ZONE } from '../../src/lib/pgTime'
import type { AmenitySheet } from '../../src/pages/dev-corridor/city/amenities'

const city = resolve(import.meta.dirname, '../../vendor/bcdatamapper/datascrapers/corridor/output/city-8km')
const sheet: AmenitySheet = JSON.parse(readFileSync(join(city, 'amenities/places.json'), 'utf8'))
const { origin, bounds } = sheet
const ids = new Set(
  sheet.places.filter((p) => p.amenity === 'transit').map((p) => Object.fromEntries(p.facts)['Stop ID']),
)
const pinned: {
  first: string
  last: string
  sha256: string
  stops: Record<string, { routes: string[] }>
  unserved: string[]
} = JSON.parse(
  readFileSync(
    resolve(import.meta.dirname, '../../src/pages/dev-corridor/city/amenities/transit-schedule.json'),
    'utf8',
  ),
)
const file = process.argv[2]
if (!file || file.startsWith('--')) throw Error('Pass the Prince George static GTFS ZIP path, then optionally --check.')
const raw = readFileSync(file)
const sha256 = createHash('sha256').update(raw).digest('hex')
if (sha256 !== pinned.sha256 || ids.size !== Object.keys(pinned.stops).length + pinned.unserved.length)
  throw Error('Refresh the BC Transit stop snapshot first.')
const archive = unzipSync(raw)
type Row = Record<string, string>
function rows(name: string) {
  const csv = Papa.parse<Row>(strFromU8(archive[name + '.txt']), { header: true, skipEmptyLines: true })
  if (csv.errors.length || !csv.data.length) throw Error('Review BC Transit ' + name)
  return csv.data
}
function index(name: string, key: string) {
  const table = rows(name)
  const map = new Map(table.map((r) => [r[key], r]))
  if (map.size !== table.length || table.some((r) => !r[key])) throw Error('Review BC Transit ' + key)
  return map
}
function group(name: string, key: string, sequence: string) {
  const grouped = new Map<string, Row[]>()
  for (const row of rows(name)) {
    const members = grouped.get(row[key]) ?? []
    members.push(row)
    grouped.set(row[key], members)
  }
  for (const members of grouped.values()) {
    members.sort((a, b) => Number(a[sequence]) - Number(b[sequence]))
    if (
      members.some(
        (r, i) =>
          !Number.isInteger(Number(r[sequence])) || (i > 0 && Number(r[sequence]) <= Number(members[i - 1][sequence])),
      )
    ) {
      throw Error('Invalid GTFS sequence in ' + name)
    }
  }
  return grouped
}

const { first, last } = pinned
const [feed] = rows('feed_info')
if (
  feed.feed_start_date !== first.replaceAll('-', '') ||
  feed.feed_end_date !== last.replaceAll('-', '') ||
  rows('agency').some((r) => r.agency_timezone !== PG_ZONE)
)
  throw Error('Review the GTFS dates or time zone.')
// BC Transit enumerates service dates, including exceptions. Never infer a
// weekday from a nearby date or treat a weekly calendar as an exception list.
if (archive['calendar.txt']) throw Error('Review new weekly BC Transit calendar rules.')
const dayMs = 86_400_000
const dayKeys = new Map<string, number>()
for (let stamp = Date.parse(first); stamp <= Date.parse(last); stamp += dayMs) {
  const day = new Date(stamp).toISOString().slice(0, 10)
  const noon = zonedTime(day, '12:00', PG_ZONE)
  if (pgDay(noon.getTime()) !== day || timeZoneOffsetMs(noon, PG_ZONE) !== pgOffsetMinutes * 60_000) {
    throw Error('Check the BC clock rules and the Node time zone database before regenerating.')
  }
  dayKeys.set(day.replaceAll('-', ''), dayKeys.size)
}
const masks = new Map<string, string[]>()
for (const { service_id, date, exception_type } of rows('calendar_dates')) {
  const offset = dayKeys.get(date)
  if (offset === undefined || !['1', '2'].includes(exception_type)) throw Error('Invalid service date or exception.')
  const mask = masks.get(service_id) ?? Array<string>(dayKeys.size).fill('0')
  mask[offset] = exception_type === '1' ? '1' : '0'
  masks.set(service_id, mask)
}
const services = new Map<string, number>()
const days: string[] = []
for (const [id, mask] of masks) {
  if (mask.includes('1')) services.set(id, days.push(mask.join('')) - 1)
}

const routes = index('routes', 'route_id')
const stations = index('stops', 'stop_id')
const trips = index('trips', 'trip_id')
const shapes = group('shapes', 'shape_id', 'shape_pt_sequence')
const paths: XY[][][] = []
const cut = new Map<string, number>()
const pathIDs = new Map<string, number>()
function routePath(shape: string, from: Row, to: Row) {
  const start = from.shape_dist_traveled
  const end = to.shape_dist_traveled
  const key = JSON.stringify([shape, start, end])
  const cached = cut.get(key)
  if (cached !== undefined) return cached
  // These GTFS calls land on exact shape vertices. Use distance along the
  // source line, since a geographically nearest point can be on another leg.
  const vertices = shapes.get(shape) ?? []
  const a = vertices.findIndex((p) => p.shape_dist_traveled === start)
  const b = vertices.findIndex((p) => p.shape_dist_traveled === end)
  if (!start || !end || a < 0 || b <= a) throw Error('Review BC Transit shape distance for ' + shape)
  const coordinates = vertices
    .slice(a, b + 1)
    .map((r) => fromGeo([Number(r.shape_pt_lon), Number(r.shape_pt_lat)], origin))
  const station = stations.get(from.stop_id)
  if (!station) throw Error('Missing GTFS stop.')
  const [x, z] = fromGeo([Number(station.stop_lon), Number(station.stop_lat)], origin)
  if (Math.hypot(coordinates[0][0] - x, coordinates[0][1] - z) > 2) throw Error('GTFS path misses its stop.')
  const clipped = bboxClip({ type: 'LineString', coordinates }, bounds).geometry
  const parts =
    clipped.type === 'LineString'
      ? [clipped.coordinates]
      : clipped.type === 'MultiLineString'
        ? clipped.coordinates
        : []
  const lines = parts
    .map((part) =>
      part
        .map(([east, south]): XY => [Math.round(east), Math.round(south)])
        .filter(([u, v], i, all) => !i || u !== all[i - 1][0] || v !== all[i - 1][1]),
    )
    .filter((part) => part.length >= 2)
  const serial = JSON.stringify(lines)
  const path = pathIDs.get(serial) ?? paths.push(lines) - 1
  pathIDs.set(serial, path)
  cut.set(key, path)
  return path
}

function departureMinute(time: string) {
  const match = /^(\d{1,2}):([0-5]\d):00$/.exec(time)
  if (!match || Number(match[1]) >= 48) throw Error('Review GTFS departure precision or service-day span.')
  return Number(match[1]) * 60 + Number(match[2])
}
const tables = new Map<string, Map<string, CallRow>>()
const regular = (rule: string) => !rule || rule === '0'
for (const [tripId, calls] of group('stop_times', 'trip_id', 'stop_sequence')) {
  const trip = trips.get(tripId)
  if (!trip || !masks.has(trip.service_id)) throw Error('Missing GTFS trip or calendar.')
  const service = services.get(trip.service_id)
  if (service === undefined) continue
  const route = routes.get(trip.route_id)?.route_short_name
  // Some terminal calls still say pickup_type=0. A rider must be able to
  // board normally here and alight at a later stop on this very trip.
  const lastDrop = calls.findLastIndex((row) => regular(row.drop_off_type))
  for (let i = 0; i < lastDrop; i++) {
    const call = calls[i]
    const id = call.stop_id
    if (!ids.has(id) || !regular(call.pickup_type)) continue
    if (!route || !pinned.stops[id]?.routes.includes(route))
      throw Error('Schedule and route facts differ at stop ' + id)
    if (!['0', '1'].includes(call.timepoint)) throw Error('Review GTFS timepoint flag.')
    const headsign = call.stop_headsign.trim() || trip.trip_headsign.trim() || null
    const path = routePath(trip.shape_id, call, calls[lastDrop])
    const groupKey = JSON.stringify([service, route, headsign, call.timepoint, path])
    const stop = tables.get(id) ?? new Map<string, CallRow>()
    const row: CallRow = stop.get(groupKey) ?? [service, route, headsign, call.timepoint === '0', path, []]
    row[5].push(departureMinute(call.departure_time))
    stop.set(groupKey, row)
    tables.set(id, stop)
  }
}

const stops = [...ids]
  .filter((id) => !pinned.unserved.includes(id))
  .sort()
  .map((id) => {
    const grouped = [...(tables.get(id)?.values() ?? [])]
    for (const row of grouped) row[5].sort((a, b) => a - b)
    return [id, grouped] as const
  })
const data = {
  provider: 'BC Transit',
  zone: PG_ZONE,
  offset: pgOffsetMinutes,
  first,
  last,
  sha256,
  origin,
  bounds,
  days,
  paths,
  stops,
}
checkedSchedule(data)
const output = join(city, 'departures/schedule.json')
const content = JSON.stringify(data) + '\n'
if (process.argv.includes('--check')) {
  if (readFileSync(output, 'utf8') !== content) throw Error('Regenerate the BC Transit timetable.')
} else {
  writeFileSync(output + '.tmp', content)
  renameSync(output + '.tmp', output)
}
console.log(stops.length, 'City stops,', paths.length, 'clipped ride paths,', days.length, 'calendars')
