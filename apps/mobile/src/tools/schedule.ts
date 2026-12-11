import { strFromU8, unzipSync } from 'fflate'
import { parseCsvRecords, parseCsvRows } from '@/lib/parseCsv'
import type { Departure } from '@/lib/mapApps/insights'
import type { Reader } from '../maps/source'

const feed = 'https://bct.tmix.se/Tmix.Cap.TdExport.WebApi/gtfs/?operatorIds=22'

export function serviceTime(now: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Vancouver',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const value = (key: string) => parts.find((p) => p.type === key)!.value
  return {
    day: value('year') + '-' + value('month') + '-' + value('day'),
    minutes: (Number(value('hour')) % 24) * 60 + Number(value('minute')),
  }
}

export type Board = Map<string, Departure[]>
const lead = (n: number) => String(n).padStart(2, '0')
export function timeText(minutes: number) {
  return lead(Math.floor(minutes / 60)) + ':' + lead(minutes % 60)
}

// BC Transit's operator 22 uses explicit service dates. Include trips from the previous
// service day after midnight, and honour cancellations and pickup restrictions.
export async function parseSchedule(bytes: Uint8Array, day: string, signal: AbortSignal) {
  const names = ['calendar_dates.txt', 'calendar.txt', 'trips.txt', 'routes.txt', 'stop_times.txt']
  let total = 0
  const files = unzipSync(bytes, {
    filter: (entry) => {
      if (!names.includes(entry.name)) return false
      total += entry.originalSize
      if (total > 24000000) throw Error('Schedule is larger than expected.')
      return true
    },
  })
  const read = (name: string) => (files[name] ? strFromU8(files[name]).replace(/^\uFEFF/, '') : '')
  const records = (name: string) => parseCsvRecords(read(name))
  const service = new Map<string, number[]>()
  const calendar = records('calendar.txt')
  const dates = records('calendar_dates.txt')
  for (const offset of [-1, 0]) {
    const date = new Date(Date.parse(day) + 86400000 * offset)
    const key = date.toISOString().slice(0, 10).replace(/-/g, '')
    const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][date.getUTCDay()]
    const ids = new Set(
      calendar.filter((r) => key >= r.start_date && key <= r.end_date && r[weekday] === '1').map((r) => r.service_id),
    )
    for (const row of dates)
      if (row.date === key) {
        if (row.exception_type === '1') ids.add(row.service_id)
        if (row.exception_type === '2') ids.delete(row.service_id)
      }
    for (const id of ids) service.set(id, [...(service.get(id) ?? []), offset * 1440])
  }
  const routes = new Map(records('routes.txt').map((r) => [r.route_id, r]))
  const trips = new Map(
    records('trips.txt')
      .filter((t) => service.has(t.service_id))
      .map((t) => [t.trip_id, t]),
  )
  const body = read('stop_times.txt')
  const first = body.indexOf('\n')
  if (!trips.size || first < 0) throw Error('No schedule published for this date.')
  const headers = parseCsvRows(body.slice(0, first))[0]
  const [trip, time, stop, pickup, headsign, exact] = [
    'trip_id',
    'departure_time',
    'stop_id',
    'pickup_type',
    'stop_headsign',
    'timepoint',
  ].map((k) => headers.indexOf(k))
  if (trip < 0 || time < 0 || stop < 0) throw Error('Unknown timetable format.')
  const board: Board = new Map()
  // Stream the large stop_times table one line at a time, yielding to native gestures.
  for (let start = first + 1, n = 0; start < body.length; n++) {
    if (n % 3000 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      if (signal.aborted) throw Error('Cancelled')
    }
    const end = body.indexOf('\n', start)
    const line = body.slice(start, end < 0 ? body.length : end).trimEnd()
    start = end < 0 ? body.length : end + 1
    const row = line.includes('"') ? parseCsvRows(line)[0] : line.split(',')
    if (!row || row[pickup] === '1') continue
    const t = trips.get(row[trip])
    if (!t) continue
    const route = routes.get(t.route_id)
    const [h, m] = (row[time] ?? '').split(':').map(Number)
    if (!route || !Number.isFinite(h + m)) continue
    for (const offset of service.get(t.service_id)!) {
      const minutes = h * 60 + m + offset
      if (minutes < 0 || minutes >= 1440) continue
      const rows = board.get(row[stop]) ?? []
      rows.push({
        minutes,
        route: t.route_id,
        name: route.route_short_name,
        to: row[headsign] || t.trip_headsign || route.route_long_name,
        exact: row[exact] !== '0',
        pickup: row[pickup],
      })
      board.set(row[stop], rows)
    }
  }
  for (const values of board.values()) values.sort((a, b) => a.minutes - b.minutes)
  if (!board.size) throw Error('No scheduled departures for this day.')
  return board
}
export async function loadSchedule(r: Reader, day: string) {
  const response = await r.get(feed)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.length > 6000000) throw Error('Schedule is larger than expected.')
  return parseSchedule(bytes, day, r.signal)
}
