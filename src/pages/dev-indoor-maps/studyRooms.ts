/** The Library's study rooms on the map, and what their free times mean right now. No DOM. */
import { CAMPUS_ZONE, type Hours } from './openHours'
import type { ClockTime, FreeSpan, PlaceHours, RoomTimes, StudyRoom } from './libraryFeed'
import listed from './study-rooms.json'

export const studyRooms = listed.rooms as StudyRoom[]
export const studyRoomsRead = listed.read
const byNumber = new Map(studyRooms.map((room) => [room.room, room]))
export const studyRoom = (number: string) => byNumber.get(number)
/** LibCal's numbers for the hours of the building and its archives. */
export const libraryPlaces: Readonly<Record<string, number>> = { library: 6514, archives: 6537 }

const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAMPUS_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})
export function campusClock(at: Date): ClockTime {
  const part: Record<string, string> = {}
  for (const { type, value } of clock.formatToParts(at)) part[type] = value
  return `${part.year}-${part.month}-${part.day}T${part.hour}:${part.minute}`
}

const day = (time: ClockTime) => time.slice(0, 10)
const days = 'Sun Mon Tue Wed Thu Fri Sat'.split(' ')
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
export function dayText(date: string, today?: string): string {
  if (date === today) return 'today'
  const at = new Date(date + 'T00:00:00Z')
  return `${days[at.getUTCDay()]}, ${months[at.getUTCMonth()]} ${at.getUTCDate()}`
}
export const timeText = (time: ClockTime) => time.slice(11).replace(/^0/, '')

/** A close at or before its open is on the next day, as in `openHours.ts`. */
const pastMidnight = ([open, close]: readonly [string, string]) => close <= open

/** Whether the building is open, by its published hours. Undefined where they do not say. */
export function openAt(place: PlaceHours | undefined, now: ClockTime): boolean | undefined {
  const on = (date: string) => place?.days.find((d) => d.date === date)?.spans
  const time = now.slice(11)
  const yesterday = day(clockAtMinute(minutes(now) - 1440))
  if (on(yesterday)?.some((span) => pastMidnight(span) && time < span[1])) return true
  return on(day(now))?.some((span) => span[0] <= time && (time < span[1] || pastMidnight(span)))
}

/** The next time the building opens, if its published hours reach that far. */
export function opensNext(place: PlaceHours | undefined, now: ClockTime): string | undefined {
  for (const { date, spans } of place?.days ?? [])
    for (const [open] of spans ?? []) if (date + 'T' + open > now) return whenText(date + 'T' + open, now)
}

/** `later` is later today; `none` is not again today. */
export type RoomState = 'free' | 'soon' | 'later' | 'none' | 'unknown'
export interface RoomStatus {
  state: RoomState
  text: string
  /** The time it is free, or is next. */
  next?: FreeSpan
}

const minutes = (time: ClockTime) => Date.parse(time + ':00Z') / 60_000
/** "14:00" for today, "Thu 8:30" within the week, then "Mon, Jan 4 8:00". */
function whenText(time: ClockTime, now: ClockTime): string {
  if (day(time) === day(now)) return timeText(time)
  const soon = minutes(day(time) + 'T00:00') - minutes(day(now) + 'T00:00') < 7 * 1440
  return dayText(day(time)).slice(0, soon ? 3 : undefined) + ' ' + timeText(time)
}

/**
 * The library lists rooms by the half hour, and the one now running may already be off its list. So a
 * room free from the next half hour is "soon", and nothing here says a room is taken.
 */
export function roomStatus(times: readonly FreeSpan[] | undefined, now: ClockTime): RoomStatus {
  if (!times) return { state: 'unknown', text: 'No live times' }
  const next = times.find(([, to]) => to > now)
  if (!next) return { state: 'none', text: 'No free times listed' }
  const [from, to] = next
  if (from <= now) return { state: 'free', text: 'Free until ' + timeText(to), next }
  if (minutes(from) - minutes(now) <= 30) return { state: 'soon', text: 'Free from ' + timeText(from), next }
  return { state: day(from) === day(now) ? 'later' : 'none', text: 'Next free ' + whenText(from, now), next }
}

export interface RoomGroup {
  title: string
  state: RoomState
  rooms: { room: StudyRoom; when: string }[]
}
/** The rooms under the words they share, soonest first, so a row says only what is its own. */
export function groupRooms(rooms: readonly StudyRoom[], times: RoomTimes | undefined, now: ClockTime): RoomGroup[] {
  if (!times) return [{ title: '', state: 'unknown', rooms: rooms.map((room) => ({ room, when: '' })) }]
  const groups = new Map<string, RoomGroup & { order: string }>()
  for (const room of rooms) {
    const { state, next } = roomStatus(times.rooms[room.id], now)
    const today = !!next && day(next[0]) === day(now)
    const [title, order, when] =
      state === 'free'
        ? ['Free now', '0', 'until ' + timeText(next![1])]
        : state === 'unknown'
          ? ['Availability unknown', '9', '']
          : state === 'soon'
            ? ['Free within 30 minutes', '1', 'from ' + timeText(next![0])]
            : !next
              ? ['No free times listed', '9', '']
              : today
                ? ['Free later today', '2', 'from ' + timeText(next[0])]
                : [
                    'Free ' + whenText(next[0], now).replace(/ [\d:]+$/, ''),
                    '3' + day(next[0]),
                    'from ' + timeText(next[0]),
                  ]
    const group = groups.get(title) ?? { title, order, state, rooms: [] }
    group.rooms.push({ room, when })
    groups.set(title, group)
  }
  return Array.from(groups.values())
    .sort((a, b) => a.order.localeCompare(b.order))
    .map(({ title, state, rooms }) => {
      // One time for all of them goes in the heading.
      const [{ when }] = rooms
      const shared = rooms.length > 1 && when && state !== 'soon' && rooms.every((r) => r.when === when)
      return shared
        ? { title: title + ' ' + when, state, rooms: rooms.map(({ room }) => ({ room, when: '' })) }
        : { title, state, rooms }
    })
}

/** The days in the answer that have any free time in any room, for choosing one. */
export function freeDays({ rooms }: RoomTimes, now: ClockTime): string[] {
  const found = new Set(
    Object.values(rooms).flatMap((spans) => spans.filter(([, to]) => to > now).map(([from]) => day(from))),
  )
  return Array.from(found).sort()
}

/** A room's free times on one day, those already over left out. */
export const freeOn = (spans: readonly FreeSpan[] = [], date: string, now: ClockTime) =>
  spans.filter(([from, to]) => day(from) === date && to > now)

/** A place's published hours as the map's own kind, for "Open now". */
export function asHours({ days }: PlaceHours): Hours {
  return {
    week: {},
    dates: days.flatMap(({ date, spans }) => (spans ? [{ from: date, spans }] : [])),
  }
}

/** The seven days shown: from today. */
export const comingDays = ({ days }: PlaceHours, now: ClockTime, count = 7) =>
  days.filter(({ date }) => date >= day(now)).slice(0, count)

/** The library's own words for a day's hours, as the page writes them. */
export const tidyHours = (words: string) => words.replace(/ [-–] /g, ' to ').replace(/, By/, '; by')

export const refreshStudyTimes = 5 * 60_000
/** Read a cached response again when it reaches five minutes. Invalid dates wait for the next regular poll. */
export function studyRefreshDelay(read: string | undefined, at: number) {
  if (!read) return 0
  const age = at - Date.parse(read)
  return !Number.isFinite(age) || age < 0 ? refreshStudyTimes : Math.max(0, refreshStudyTimes - age)
}

function validSlotTime(time: unknown): time is ClockTime {
  if (typeof time !== 'string' || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return false
  const instant = minutes(time)
  return Number.isFinite(instant) && new Date(instant * 60_000).toISOString().startsWith(time)
}

/** Allow one missed refresh and a minute of clock skew. A malformed slot cannot establish availability. */
export function currentStudyTimes(data: RoomTimes | undefined, at: number) {
  if (!data?.rooms || typeof data.rooms !== 'object' || Array.isArray(data.rooms) || typeof data.read !== 'string')
    return
  const age = at - Date.parse(data.read)
  if (!(age >= -60_000 && age < 2 * refreshStudyTimes)) return
  if (!studyRooms.some((room) => Array.isArray(data.rooms[room.id]))) return
  for (const spans of Object.values(data.rooms)) {
    if (
      !Array.isArray(spans) ||
      spans.some(
        (span) => !Array.isArray(span) || span.length !== 2 || !span.every(validSlotTime) || span[0] >= span[1],
      )
    )
      return
  }
  return data
}

const clockAtMinute = (minute: number) => new Date(minute * 60_000).toISOString().slice(0, 16)

/** Cut known closures out of the booking feed, even when a single slot crosses a break or midnight.
 * Missing hours leave the room's published times intact, with an unconfirmed-hours notice. */
function withinLibraryHours(times: RoomTimes, library: PlaceHours): RoomTimes {
  const closed: FreeSpan[] = []
  // How far the openings so far reach. A late one runs into the next day.
  let cursor = ''
  for (const { date, spans } of library.days) {
    if (!spans) continue
    const midnight = date + 'T00:00'
    const tomorrow = clockAtMinute(minutes(midnight) + 1440)
    if (cursor < midnight) cursor = midnight
    for (const span of spans) {
      const [opens, shuts] = span
      const start = date + 'T' + opens
      const end = shuts === '24:00' ? tomorrow : (pastMidnight(span) ? day(tomorrow) : date) + 'T' + shuts
      if (cursor < start) closed.push([cursor, start])
      if (cursor < end) cursor = end
    }
    if (cursor < tomorrow) closed.push([cursor, tomorrow])
  }
  if (!closed.length) return times
  function available([from, to]: FreeSpan) {
    const result: FreeSpan[] = []
    for (const [start, end] of closed) {
      if (start >= to) break
      if (end <= from) continue
      if (from < start) result.push([from, start])
      from = end
      if (from >= to) break
    }
    if (from < to) result.push([from, to])
    return result
  }
  const rooms = Object.fromEntries(Object.entries(times.rooms).map(([id, spans]) => [id, spans.flatMap(available)]))
  return { ...times, rooms }
}

/** Use the same campus clock and usable slots for room details, search, the floor and the list. */
export function studyAvailability(data: RoomTimes | undefined, hours: PlaceHours[] | undefined, instant: Date) {
  const now = campusClock(instant)
  const library = hours?.find(({ id }) => id === libraryPlaces.library)
  const fresh = currentStudyTimes(data, instant.getTime())
  const times = fresh && library ? withinLibraryHours(fresh, library) : fresh
  const open = openAt(library, now)
  return {
    times,
    hours,
    library,
    now,
    open,
    opens: open === false ? opensNext(library, now) : undefined,
    stale: !!data && !fresh,
    status: (id: number) => roomStatus(times?.rooms[id], now),
  }
}
export type StudyAvailability = ReturnType<typeof studyAvailability>

export { readStudyLink, studyParams, studyLengths, studyArrival } from '../../../packages/map-apps/src/indoorLinkValues'
export const lengthLabel = (value: number) => (value ? value + ' minutes' : 'Any length')
export const arrivalLabel = (value: number) => (value ? 'In ' + value + ' minutes' : 'Now')

/** Both clients describe the same filtered list, including opening hours separately from room availability. */
export function studyVisit(
  availability: StudyAvailability,
  options: {
    large: boolean
    accessible: boolean
    after: number
    duration: number
  },
) {
  const { times, now, open, opens } = availability
  const { large, accessible, after, duration } = options
  const rooms = studyRooms.filter((room) => (!large || room.seats >= 4) && (!accessible || room.accessible))
  const groups = studyWindow(rooms, availability, after, duration)
  const free = groups.find(({ state }) => state === 'free')?.rooms.length ?? 0
  const title = !times
    ? rooms.length + (rooms.length === 1 ? ' study room' : ' study rooms')
    : duration
      ? free
        ? free + (free === 1 ? ' room fits' : ' rooms fit') + ' your visit'
        : 'No listed times cover this visit'
      : open === false
        ? 'The library is closed'
        : free
          ? free + (free === 1 ? ' room' : ' rooms') + ' free now'
          : 'No free times listed right now'
  const details =
    times &&
    [
      open === false && (opens ? 'Opens ' + opens + '.' : 'The library is closed.'),
      open === undefined && 'Building hours unconfirmed.',
      'Live from the library, checked at ' + timeText(campusClock(new Date(times.read))),
    ]
      .filter(Boolean)
      .join(' ')
  const timed = !!times && duration > 0
  const soon = groups.find(({ state }) => state === 'soon')?.rooms.length
  // The building badge is short enough to fit beside the map controls.
  const note = !times
    ? title
    : timed
      ? free
        ? free + (free === 1 ? ' room fits' : ' rooms fit')
        : 'No matching times'
      : open === false
        ? 'Library closed'
        : free
          ? free + (free === 1 ? ' room free' : ' rooms free')
          : soon
            ? soon + ' free soon'
            : 'None free now'
  return { groups, title, details, times, now, timed, note }
}

/** Absolute, continuous spans in the same campus clock as the library feed. No joining across a gap. */
export function studyWindow(
  rooms: readonly StudyRoom[],
  { times, now }: StudyAvailability,
  after: number,
  duration: number,
) {
  if (!times || !duration) return groupRooms(rooms, times, now)
  const start = minutes(now) + after
  const end = start + duration
  const matches = rooms.flatMap((room) => {
    const span = times.rooms[room.id]?.find(([a, b]) => minutes(a) <= start && end <= minutes(b))
    return span ? [{ room, when: 'until ' + timeText(span[1]) }] : []
  })
  return matches.length
    ? [
        {
          title: 'Available ' + timeText(clockAtMinute(start)) + '–' + timeText(clockAtMinute(end)),
          state: 'free' as const,
          rooms: matches,
        },
      ]
    : []
}
