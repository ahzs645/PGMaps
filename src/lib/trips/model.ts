/**
 * A trip: days of stops in order, each stop with its own place, time, note and a tick for what was
 * done (docs/library-and-sharing.md, **Trips**). Pure and DOM-free: the web page keeps trips in
 * IndexedDB, and PGMaps Field reads the same share.
 *
 * The ids of a trip, its days and its stops are random share ids, made for travelling: two people
 * who both added to one trip merge their copies by them (`mergeTrips`).
 */
import { MAX_TITLE_LENGTH, asRecord, cleanText, randomId, roundCoordinate, validRecordId } from '../library/model'

export const MAX_TRIP_DAYS = 30
export const MAX_DAY_STOPS = 40
export const MAX_STOP_NOTE = 500
export { MAX_TITLE_LENGTH }

/** One colour a day, repeating; the first ones tell apart best on a light and a dark map. */
export const DAY_COLOURS = [
  '#2563eb',
  '#dc2626',
  '#15803d',
  '#9333ea',
  '#c2410c',
  '#0e7490',
  '#be185d',
  '#4d7c0f',
] as const
export const dayColour = (index: number) => DAY_COLOURS[index % DAY_COLOURS.length]

export interface TripStop {
  id: string
  name: string
  /** `[lng, lat]`, or null for a place not yet found on the map. */
  at: [number, number] | null
  /** "HH:MM", or '' when no time is set. */
  time: string
  note: string
  done: boolean
}

export interface TripDay {
  id: string
  title: string
  stops: TripStop[]
}

export interface Trip {
  id: string
  name: string
  /** "YYYY-MM-DD" of day 1, or ''. */
  startDate: string
  days: TripDay[]
}

/** Short: every stop's id is in the link. 36^8 is plenty for the few hundred stops a trip holds. */
export const newTripPartId = (random?: () => number) => randomId(8, random)

export function createDay(): TripDay {
  return { id: newTripPartId(), title: '', stops: [] }
}

export function createTrip(name: string): Trip {
  return { id: randomId(20), name: cleanText(name, MAX_TITLE_LENGTH), startDate: '', days: [createDay()] }
}

export function createStop(name: string, at: readonly [number, number] | null): TripStop {
  return {
    id: newTripPartId(),
    name: cleanText(name, MAX_TITLE_LENGTH),
    at: readAt(at),
    time: '',
    note: '',
    done: false,
  }
}

// --- Reading untrusted values --------------------------------------------------------------------

function readAt(value: unknown): [number, number] | null {
  if (!Array.isArray(value)) return null
  const [lng, lat] = value as unknown[]
  if (typeof lng !== 'number' || typeof lat !== 'number' || !Number.isFinite(lng) || !Number.isFinite(lat)) return null
  if (Math.abs(lng) > 180 || Math.abs(lat) > 85) return null
  return [roundCoordinate(lng), roundCoordinate(lat)]
}

const readTime = (value: unknown) =>
  typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : ''

function readDate(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return ''
  const time = Date.parse(value + 'T00:00:00Z')
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value) ? value : ''
}

/**
 * A trip from storage or a share, checked and clamped, or null when there is no trip in it. A
 * missing or repeated part id gets a new one, since merging and lists need them unique. A stop past
 * a limit is dropped and counted.
 */
export function readTrip(value: unknown): { trip: Trip; skipped: number } | null {
  const record = asRecord(value)
  if (!record || !validRecordId(record.id) || !Array.isArray(record.days)) return null
  const used = new Set<string>()
  const partId = (id: unknown) => {
    const kept = validRecordId(id) && !used.has(id) ? id : newTripPartId()
    used.add(kept)
    return kept
  }
  let skipped = 0
  const days: TripDay[] = []
  for (const entry of record.days) {
    const day = asRecord(entry)
    const stops = Array.isArray(day?.stops) ? (day.stops as unknown[]) : []
    if (!day || days.length >= MAX_TRIP_DAYS) {
      skipped += Math.max(1, stops.length)
      continue
    }
    const read: TripStop[] = []
    for (const item of stops) {
      const stop = asRecord(item)
      const name = cleanText(stop?.name, MAX_TITLE_LENGTH)
      if (!stop || !name || read.length >= MAX_DAY_STOPS) {
        skipped++
        continue
      }
      read.push({
        id: partId(stop.id),
        name,
        at: readAt(stop.at),
        time: readTime(stop.time),
        note: cleanText(stop.note, MAX_STOP_NOTE, true),
        done: stop.done === true,
      })
    }
    days.push({ id: partId(day.id), title: cleanText(day.title, MAX_TITLE_LENGTH), stops: read })
  }
  if (!days.length) return null
  const name = cleanText(record.name, MAX_TITLE_LENGTH)
  return { trip: { id: record.id, name, startDate: readDate(record.startDate), days }, skipped }
}

// --- Reading a trip ------------------------------------------------------------------------------

export const tripStops = (trip: Trip): TripStop[] => trip.days.flatMap((day) => day.stops)

export function tripProgress(trip: Trip): { stops: number; done: number } {
  const stops = tripStops(trip)
  return { stops: stops.length, done: stops.filter((stop) => stop.done).length }
}

/** The date of a day as "YYYY-MM-DD", or '' when the trip has no start. */
export function dayDate(trip: Pick<Trip, 'startDate'>, index: number): string {
  if (!trip.startDate) return ''
  return new Date(Date.parse(trip.startDate + 'T00:00:00Z') + index * 86_400_000).toISOString().slice(0, 10)
}

// --- Merging -------------------------------------------------------------------------------------

export interface TripNews {
  /** Stops in theirs that mine lacks and that still fit. */
  added: number
  /** Stops of mine they ticked off. */
  done: number
  /** Stops that do not fit mine's limits and would be left out. */
  leftOut: number
}

/**
 * `mine` plus what is new in `theirs`: days and stops it lacks, ticks, and a time or note where
 * mine has none. Nothing of mine is removed, moved or overwritten, so merging the same copy twice
 * changes nothing. A stop deleted here comes back when their copy still has it: a share carries no
 * record of what was deleted.
 */
export function mergeTrips(mine: Trip, theirs: Trip): { trip: Trip; news: TripNews } {
  const news: TripNews = { added: 0, done: 0, leftOut: 0 }
  const theirStops = new Map(tripStops(theirs).map((stop) => [stop.id, stop]))
  const myStops = new Set(tripStops(mine).map((stop) => stop.id))
  const theirDays = new Map(theirs.days.map((day) => [day.id, day]))
  const myDays = new Set(mine.days.map((day) => day.id))
  const added = (day: TripDay | undefined, room: number) => {
    const fresh = (day?.stops ?? []).filter((stop) => !myStops.has(stop.id))
    const kept = fresh.slice(0, Math.max(0, room))
    news.added += kept.length
    news.leftOut += fresh.length - kept.length
    return kept
  }
  const days = mine.days.map((day): TripDay => {
    const other = theirDays.get(day.id)
    const stops = day.stops.map((stop) => {
      const copy = theirStops.get(stop.id)
      if (!copy) return stop
      if (copy.done && !stop.done) news.done++
      return {
        ...stop,
        at: stop.at ?? copy.at,
        time: stop.time || copy.time,
        note: stop.note || copy.note,
        done: stop.done || copy.done,
      }
    })
    return {
      ...day,
      title: day.title || (other?.title ?? ''),
      stops: [...stops, ...added(other, MAX_DAY_STOPS - stops.length)],
    }
  })
  for (const day of theirs.days) {
    if (myDays.has(day.id)) continue
    const stops = added(day, days.length < MAX_TRIP_DAYS ? MAX_DAY_STOPS : 0)
    if (days.length < MAX_TRIP_DAYS) days.push({ ...day, stops })
  }
  return { trip: { ...mine, startDate: mine.startDate || theirs.startDate, days }, news }
}
