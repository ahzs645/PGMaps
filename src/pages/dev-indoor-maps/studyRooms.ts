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

/** Whether the building is open, by its published hours. Undefined where they do not say. */
export function openAt(place: PlaceHours | undefined, now: ClockTime): boolean | undefined {
  const spans = place?.days.find(({ date }) => date === day(now))?.spans
  const time = now.slice(11)
  return spans?.some(([open, close]) => open <= time && time < close)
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
