/* global console */
/**
 * Gives a trip the departures of its trains on its dates (docs/trip-options.md, "Trains by the clock").
 *
 *   node scripts/trip-options/add-times.mjs <trip-options.json> --gtfs <zip> [--signs <json>] [--out <file>]
 *
 * The timetable is read here from the one national file, so nothing about the trip leaves this computer. `--signs` has
 * what stands at the platforms, by `line|from|to` with the names of the stations: `{ "platform": "14", "towards": "…" }`.
 * It also has rides the timetable leaves out, `{ "times": ["09:40-09:50"], "also": { "weekdays": [6, 0], "times": [] } }`
 * with Sunday as 0, and `{ "skip": true }` for one it gets wrong.
 */
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { URL } from 'node:url'
import { parseArgs } from 'node:util'
import { byService, isOfLine, minutes, rideOn, stopsOf, titled, worthTaking } from './times-core.mjs'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    gtfs: { type: 'string' },
    lines: { type: 'string', default: new URL('lines-japan.json', import.meta.url).pathname },
    signs: { type: 'string' },
    source: { type: 'string', default: 'https://jbb.ghsq.de/gtfs/jp-jr.gtfs.zip' },
    out: { type: 'string' },
  },
})
if (!positionals[0] || !values.gtfs) throw Error('Name the trip file and --gtfs.')
const trip = JSON.parse(readFileSync(positionals[0], 'utf8'))
const lines = JSON.parse(readFileSync(values.lines, 'utf8'))
const signs = values.signs ? JSON.parse(readFileSync(values.signs, 'utf8')) : {}

/** Rows of a table in the zip, without unpacking it to disk. No field of these tables has a comma inside. */
async function* rows(table, ...fields) {
  const child = spawn('unzip', ['-p', values.gtfs, `${table}.txt`])
  let at
  for await (const line of createInterface({ input: child.stdout })) {
    const cells = line.split(',')
    if (at) yield at.map((index) => cells[index])
    else at = fields.map((field) => cells.indexOf(field))
  }
}

const dates = Array.from({ length: trip.dayCount }, (_, day) =>
  new Date(Date.parse(`${trip.startDate}T00:00:00Z`) + day * 864e5).toISOString().slice(0, 10),
)
const english = new Map()
for await (const [table, language, words, id] of rows(
  'translations',
  'table_name',
  'language',
  'translation',
  'record_id',
))
  if (table === 'stops' && language === 'en') english.set(id, words)
const stops = []
for await (const [id, name, lon, lat] of rows('stops', 'stop_id', 'stop_name', 'stop_lon', 'stop_lat'))
  stops.push({ id, name, english: english.get(id), at: [Number(lon), Number(lat)] })
const stopNames = new Map(stops.map(({ id, name }) => [id, name.replace(/[(（].*/, '')]))
const routeNames = new Map()
for await (const [id, name] of rows('routes', 'route_id', 'route_short_name')) routeNames.set(id, name)
const trains = new Map()
for await (const [id, service, route] of rows('trips', 'trip_id', 'service_id', 'route_id'))
  trains.set(id, { service, name: routeNames.get(route) ?? '' })

const places = { ...trip.places, ...trip.work?.places }
const rides = new Map()
const follows = new Set()
for (const { steps } of [...trip.journeys, ...(trip.work?.journeys ?? [])]) {
  let before
  for (const { mode, line, from, to, minutes: takes } of steps) {
    if (mode !== 'ride' || !line || !places[from] || !places[to]) continue
    const key = [line, from, to].join('|')
    const ride = rides.get(key) ?? { line, from, to, takes, found: [] }
    ride.takes = Math.max(ride.takes, takes)
    rides.set(key, ride)
    if (before) follows.add(`${before}>${key}`)
    before = key
  }
}
for (const ride of rides.values()) {
  ride.on = new Set(stopsOf(places[ride.from], stops))
  ride.off = new Set(stopsOf(places[ride.to], stops))
}
const boarding = new Set([...rides.values()].flatMap(({ on }) => [...on]))

function look(id, calls) {
  if (!calls.some(({ stop }) => boarding.has(stop))) return
  const { name } = trains.get(id)
  const words = calls.map(({ stop }) => stopNames.get(stop))
  for (const ride of rides.values()) {
    const found = rideOn(calls, ride.on, ride.off)
    // The long way round a loop, or a train that waits somewhere, is not this ride.
    if (!found || found.arr - found.dep > ride.takes * 1.5 + 5) continue
    if (isOfLine(lines[ride.line], { name, calls: words }))
      ride.found.push({ ...found, id, name, last: calls[calls.length - 1].stop })
  }
}
let current
let calls = []
for await (const [id, arr, dep, stop] of rows('stop_times', 'trip_id', 'arrival_time', 'departure_time', 'stop_id')) {
  if (id !== current) {
    if (current) look(current, calls)
    current = id
    calls = []
  }
  calls.push({ stop, arr: minutes(arr || dep), dep: minutes(dep || arr) })
}
look(current, calls)

const wanted = new Map(
  [...rides.values()].flatMap(({ found }) => found.map(({ id }) => [trains.get(id).service, new Set()])),
)
const compact = new Map(dates.map((date) => [date.replaceAll('-', ''), date]))
for await (const [service, date, kind] of rows('calendar_dates', 'service_id', 'date', 'exception_type'))
  if (kind === '1' && compact.has(date)) wanted.get(service)?.add(compact.get(date))

const words = []
const word = (text) => {
  if (!text) return -1
  if (!words.includes(text)) words.push(text)
  return words.indexOf(text)
}
const named = (name) => {
  if (!/\D/.test(name)) return ''
  const kind = Object.keys(lines.names).find((start) => name.startsWith(start))
  return kind ? `${lines.names[kind]} ${name.slice(kind.length).replace('号', '')}`.trim() : ''
}
/** Only a train that carries on into the next ride of some journey needs a number, to say "stay on". */
const numbers = new Map()
for (const pair of follows) {
  const [a, b] = pair.split('>').map((key) => rides.get(key))
  const ids = new Set(b.found.map(({ id }) => id))
  for (const { id } of a.found) if (ids.has(id) && !numbers.has(id)) numbers.set(id, numbers.size)
}
const clock = (time) => minutes(`${time}:00`)
const out = [...rides.values()].map(({ line, from, to, found }) => {
  const { times, also, skip, ...sign } = signs[[line, places[from].name, places[to].name].join('|')] ?? {}
  const written = (date) =>
    [...times, ...(also?.weekdays.includes(new Date(`${date}T00:00:00Z`).getUTCDay()) ? also.times : [])]
      .sort()
      .map((time) => [...time.split('-').map(clock), -1, -1, -1])
  const read = (date) =>
    worthTaking(found.filter(({ id }) => wanted.get(trains.get(id).service).has(date))).map(
      ({ dep, arr, id, name, last }) => [
        dep,
        arr,
        word(titled(english.get(last) ?? stopNames.get(last))),
        word(named(name)),
        numbers.get(id) ?? -1,
      ],
    )
  const runs = (date) => (skip ? [] : times ? written(date) : read(date))
  return {
    line,
    from,
    to,
    ...sign,
    days: byService(dates.map((date) => [date, runs(date)])).filter((day) => day.runs.length),
  }
})
trip.trains = {
  source: values.source,
  checked: new Date().toISOString().slice(0, 10),
  words,
  rides: out.filter(({ days }) => days.length),
}
for (const { line, from, to, days, platform } of out)
  console.log(
    days.length ? 'ok  ' : 'NONE',
    `${line} | ${places[from].name} > ${places[to].name}`,
    platform ? `platform ${platform}` : '',
    days.map((day) => `${day.dates.length} days ${day.runs.length}`).join(', '),
  )
if (values.out) writeFileSync(values.out, JSON.stringify(trip))
console.log(`${trip.trains.rides.length} of ${out.length} rides, ${JSON.stringify(trip.trains).length} bytes`)
