import { bool, distinct, int, list, strictObject, text } from '@/lib/jsonGuards'
import { pgDay, PG_ZONE } from '../live/readings'
import type { XY } from '../sceneData'

const minute = 60_000
const dayMs = 1440 * minute

/** Consecutive service days are 24 hours throughout this edition. The generator
 * verifies the offset against a current America/Vancouver database. Older phones
 * may still assume a BC clock change in November 2026. */
export const pgOffsetMinutes = -420

export type Departure = {
  route: string
  headsign: string | null
  time: string
  approximate: boolean
  serviceDay: string
  paths: XY[][]
}
export type DepartureBoard = {
  status: 'ok' | 'before' | 'expired' | 'unknown'
  day: string
  first: string
  last: string
  servesToday: boolean
  departures: Departure[]
}

type Group = Omit<Departure, 'time' | 'serviceDay'> & { days: string; minutes: number[] }
export type Schedule = {
  first: string
  last: string
  stops: ReadonlyMap<string, readonly Group[]>
}
export type CallRow = [
  service: number,
  route: string,
  headsign: string | null,
  approximate: boolean,
  path: number,
  minutes: number[],
]

function civilDay(raw: unknown) {
  const date = text(raw, 'BC Transit service day', 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(date).toISOString().slice(0, 10) !== date) {
    throw Error('Invalid BC Transit service day.')
  }
  return date
}

function readPath(raw: unknown): XY[][] {
  return list(raw, 'Route sections', 32).map((part) => {
    const line = list(part, 'Route line', 2000, 2).map((v): XY => {
      const [x, z] = list(v, 'Route point', 2, 2)
      return [int(x, 'East', -2000, 2000), int(z, 'South', -2000, 2000)]
    })
    if (line.some(([x, z], i) => i > 0 && x === line[i - 1][0] && z === line[i - 1][1])) {
      throw Error('Repeated BC Transit route point.')
    }
    return line
  })
}

/** Validate the optional downtown extract before it can supply labels or paths. */
export function checkedSchedule(raw: unknown): Schedule {
  const sheet = strictObject(raw, 'BC Transit timetable', [
    'provider',
    'zone',
    'offset',
    'first',
    'last',
    'sha256',
    'origin',
    'bounds',
    'days',
    'paths',
    'stops',
  ])
  if (
    sheet.provider !== 'BC Transit' ||
    sheet.zone !== PG_ZONE ||
    sheet.offset !== pgOffsetMinutes ||
    !/^[0-9a-f]{64}$/.test(text(sheet.sha256, 'GTFS checksum', 64))
  )
    throw Error('Unexpected BC Transit edition.')
  const frame = (value: unknown, expected: number[]) =>
    list(value, 'Transit frame', expected.length, expected.length).every((v, i) => v === expected[i])
  if (!frame(sheet.origin, [-122.746, 53.916]) || !frame(sheet.bounds, [-2000, -2000, 2000, 2000])) {
    throw Error('The BC Transit paths belong to a different city frame.')
  }
  const first = civilDay(sheet.first)
  const last = civilDay(sheet.last)
  const length = int((Date.parse(last) - Date.parse(first)) / dayMs + 1, 'Timetable days', 1, 366)
  const days = list(sheet.days, 'Service calendars', 512, 1).map((day) => {
    const active = text(day, 'Service dates', length)
    if (active.length !== length || !/^[01]+$/.test(active) || !active.includes('1'))
      throw Error('Invalid BC Transit calendar.')
    return active
  })
  const paths = list(sheet.paths, 'Scheduled paths', 2000, 1).map(readPath)
  const stops = new Map<string, Group[]>()
  for (const entry of list(sheet.stops, 'City stops', 1000, 1)) {
    const [rawId, rows] = list(entry, 'Stop record', 2, 2)
    const id = text(rawId, 'Stop ID', 20)
    if (!/^\d+$/.test(id) || stops.has(id)) throw Error('Invalid or repeated City stop ID.')
    const groups = list(rows, 'Scheduled services', 500, 1).map((row) => {
      const [calendar, route, headsign, approx, path, times] = list(row, 'Scheduled service', 6, 6)
      const minutes = list(times, 'Scheduled times', 2880, 1).map((n) => int(n, 'Departure minute', 0, 2879))
      distinct(minutes, 'Duplicate scheduled departure.')
      return {
        days: days[int(calendar, 'Calendar', 0, days.length - 1)],
        route: text(route, 'Route', 20),
        headsign: headsign === null ? null : text(headsign, 'Headsign', 120),
        approximate: bool(approx, 'Approximate departure'),
        paths: paths[int(path, 'Scheduled path', 0, paths.length - 1)],
        minutes,
      }
    })
    stops.set(id, groups)
  }
  return { first, last, stops }
}

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (millis: number) => new Date(millis).toISOString().slice(0, 10)

/** Upcoming scheduled pickups for the selected stop on the real PG civil day.
 * A 25:10 trip runs at 01:10 on the next day, using the original service calendar. */
export function nextDepartures(schedule: Schedule, stopId: string, now: Date | number, limit = 3): DepartureBoard {
  const instant = typeof now === 'number' ? now : now.getTime()
  if (!Number.isFinite(instant)) throw RangeError('Invalid departure clock.')
  const { first, last, stops } = schedule
  const wall = instant + pgOffsetMinutes * minute
  const groups = stops.get(stopId)
  const status =
    wall < Date.parse(first) ? 'before' : wall >= Date.parse(last) + dayMs ? 'expired' : groups ? 'ok' : 'unknown'
  const board: DepartureBoard = {
    status,
    day: status === 'before' || status === 'expired' ? pgDay(instant) : iso(wall),
    first,
    last,
    servesToday: false,
    departures: [],
  }
  if (status !== 'ok' || !groups) return board
  const today = Date.parse(board.day)
  const index = (today - Date.parse(first)) / dayMs
  for (const { days, minutes, route, headsign, approximate, paths } of groups) {
    for (const scheduled of minutes) {
      const carry = scheduled >= 1440 ? 1 : 0
      if (days[index - carry] !== '1') continue
      board.servesToday = true
      const time = scheduled % 1440
      if (today + time * minute < wall) continue
      board.departures.push({
        route,
        headsign,
        approximate,
        paths,
        time: pad(Math.floor(time / 60)) + ':' + pad(time % 60),
        serviceDay: carry ? iso(today - dayMs) : board.day,
      })
    }
  }
  board.departures.sort(
    (a, b) => a.time.localeCompare(b.time) || a.route.localeCompare(b.route, 'en', { numeric: true }),
  )
  board.departures = board.departures.slice(0, Math.max(0, Math.floor(limit)))
  return board
}
