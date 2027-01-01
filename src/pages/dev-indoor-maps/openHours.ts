/**
 * Weekly opening hours in one format, for doors and offices alike. Times are the campus's own whatever the
 * viewer's zone, and follow its clock changes as the browser knows them. No DOM.
 */
export const CAMPUS_ZONE = 'America/Vancouver'
export const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
export type Weekday = (typeof weekdays)[number]
/** "HH:MM". A close at or before its open is on the next day. A close may be "24:00". */
export type Span = [open: string, close: string]
export interface DatedHours {
  /** YYYY-MM-DD, both ends included. */
  from: string
  to?: string
  spans: Span[]
  note?: string
}
export interface Hours {
  /** A day left out, or with no spans, is closed. */
  week: Partial<Record<Weekday, Span[]>>
  /** In place of the week on those dates. Where two hold a date, the shorter one counts: a holiday inside a term. */
  dates?: DatedHours[]
  source?: string
  /** The day somebody last checked them. */
  checked?: string
}

const MINUTE = 60_000
const DAY = 1440
const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const months = 'January February March April May June July August September October November December'.split(' ')

/** A calendar day as a whole number, so that days can be counted without a zone. Day 0 is a Thursday. */
const dayOf = (date: string) => Date.parse(date + 'T00:00:00Z') / 86_400_000
const weekdayOf = (day: number) => (((day + 3) % 7) + 7) % 7
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))

function fail(what: string): never {
  throw Error('Hours: ' + what)
}
const record = (value: unknown, what: string): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : fail(what + ' must be an object.')
function only(value: Record<string, unknown>, keys: readonly string[], what: string) {
  const other = Object.keys(value).find((key) => !keys.includes(key))
  if (other !== undefined) fail(`${what} has an unknown entry "${other}".`)
}
function words(value: unknown, what: string) {
  if (value === undefined) return undefined
  return typeof value === 'string' && value.trim() ? value.trim() : fail(what + ' must be words.')
}
/** A real calendar date, or an error naming it. */
export function parseDate(value: unknown, what: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) fail(what + ' must be a date like 2027-01-31.')
  const day = dayOf(value)
  if (!Number.isFinite(day) || new Date(day * 86_400_000).toISOString().slice(0, 10) !== value)
    fail(`${what} is not a date: ${value}.`)
  return value
}
/** Review at a year, as for the public places on the map. This flags evidence, never changes access rules. */
export function reviewDate(checked: string, on: string) {
  const yearBefore = String(Number(on.slice(0, 4)) - 1).padStart(4, '0') + on.slice(4)
  if (checked > on) return 'future'
  if (checked < yearBefore) return 'old'
}

function parseSpans(value: unknown, what: string): Span[] {
  if (!Array.isArray(value)) fail(what + ' must be a list of times.')
  const spans = value.map((span: unknown): Span => {
    if (!Array.isArray(span) || span.length !== 2) fail(what + ' needs an opening and a closing time.')
    const [open, close]: unknown[] = span
    const time = (t: unknown): t is string => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)
    if (!time(open) || !(time(close) || close === '24:00')) fail(`${what} has a time that is not like 08:30.`)
    return [open, close]
  })
  spans.sort((a, b) => minutesOf(a[0]) - minutesOf(b[0]))
  spans.slice(1).forEach(([open], i) => {
    if (minutesOf(open) < closeOf(spans[i])) fail(what + ' has times that overlap.')
  })
  return spans
}
/** Minutes from the start of the day it opens on. */
const closeOf = ([open, close]: Span) => minutesOf(close) + (minutesOf(close) <= minutesOf(open) ? DAY : 0)

/** Reads hours from a file, or throws an error that says what is wrong with them. */
export function parseHours(value: unknown): Hours {
  const given = record(value, 'The hours')
  only(given, ['week', 'dates', 'source', 'checked'], 'The hours')
  const days = record(given.week, 'The week')
  only(days, weekdays, 'The week')
  const week: Hours['week'] = {}
  for (const day of weekdays)
    if (days[day] !== undefined) week[day] = parseSpans(days[day], names[weekdays.indexOf(day)])
  const hours: Hours = { week }
  if (given.dates !== undefined) {
    if (!Array.isArray(given.dates)) fail('The dates must be a list.')
    hours.dates = given.dates.map((item: unknown): DatedHours => {
      const entry = record(item, 'A dated entry')
      only(entry, ['from', 'to', 'spans', 'note'], 'A dated entry')
      const from = parseDate(entry.from, 'The first day')
      const to = entry.to === undefined ? undefined : parseDate(entry.to, 'The last day')
      if (to !== undefined && to < from) fail(`The last day, ${to}, is before the first, ${from}.`)
      const note = words(entry.note, 'A note')
      return { from, ...(to && { to }), spans: parseSpans(entry.spans, from), ...(note && { note }) }
    })
  }
  const source = words(given.source, 'The source')
  if (source) hours.source = source
  if (given.checked !== undefined) hours.checked = parseDate(given.checked, 'The day checked')
  return hours
}

const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAMPUS_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})
/** The campus calendar and clock at a moment: a day number, and minutes since its midnight. */
function wall(at: number) {
  const part: Record<string, string> = {}
  for (const { type, value } of clock.formatToParts(at)) part[type] = value
  return {
    day: dayOf(`${part.year}-${part.month}-${part.day}`),
    minute: Number(part.hour) * 60 + Number(part.minute),
  }
}
/**
 * The moment a campus clock first shows so many minutes past a day's midnight. A time that a clock change skips
 * is the moment of the change, and of one shown twice it is the first.
 */
export function campusTime(day: number, minute: number): Date {
  const wanted = day * DAY + minute
  // As if the clock ran on UTC, then by each offset in use round that day.
  const plain = wanted * MINUTE
  const shows = (at: number) => {
    const { day: d, minute: m } = wall(at)
    return d * DAY + m
  }
  const offsets = [plain - DAY * MINUTE, plain + DAY * MINUTE].map((near) => Math.floor(near / MINUTE) - shows(near))
  const tries = offsets.map((offset) => plain + offset * MINUTE).sort((a, b) => a - b)
  const exact = tries.find((at) => shows(at) === wanted)
  if (exact !== undefined) return new Date(exact)
  // Skipped: the clock jumps from before it to after it between the two.
  let [before, after] = [tries[0], tries[1]]
  while (after - before > MINUTE) {
    const middle = before + Math.floor((after - before) / 2 / MINUTE) * MINUTE
    if (shows(middle) < wanted) before = middle
    else after = middle
  }
  return new Date(after)
}
/** The moment of a campus date and time written "2027-01-31T14:30", or nothing when it is not one. */
export function readCampusTime(text: string): Date | undefined {
  const [, date, hour, minute] = /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):([0-5]\d)$/.exec(text) ?? []
  if (!date) return undefined
  try {
    return campusTime(dayOf(parseDate(date, 'The date')), Number(hour) * 60 + Number(minute))
  } catch {
    return undefined
  }
}
const dateOf = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10)
const two = (n: number) => String(n).padStart(2, '0')
/** The other way round: "2027-01-31T14:30" on the campus's own clock. */
export function writeCampusTime(at: Date): string {
  const { day, minute } = wall(at.getTime())
  return `${dateOf(day)}T${two(Math.floor(minute / 60))}:${two(minute % 60)}`
}

type Dated = { from: number; to: number; spans: Span[] }
const dated = new WeakMap<Hours, Dated[]>()
function spansOn(hours: Hours, day: number): readonly Span[] {
  let dates = dated.get(hours)
  if (!dates) {
    dates = (hours.dates ?? []).map(({ from, to = from, spans }) => ({ from: dayOf(from), to: dayOf(to), spans }))
    dates.sort((a, b) => a.to - a.from - (b.to - b.from))
    dated.set(hours, dates)
  }
  return dates.find(({ from, to }) => day >= from && day <= to)?.spans ?? hours.week[weekdays[weekdayOf(day)]] ?? []
}
const runsOn = (hours: Hours, day: number) =>
  spansOn(hours, day)
    .map((span): [number, number] => [
      campusTime(day, minutesOf(span[0])).getTime(),
      campusTime(day, closeOf(span)).getTime(),
    ])
    // Hours wholly inside the hour a clock change skips.
    .filter(([open, close]) => close > open)

/** Where nothing changes within a week of the last dated entry, nothing ever does. */
function lastDay(hours: Hours, day: number) {
  return Math.max(day, ...(hours.dates ?? []).map(({ from, to = from }) => dayOf(to))) + 8
}
/** The end of the unbroken opening a moment is in. `Infinity` when it never ends. */
function closes(hours: Hours, at: number): number | undefined {
  const { day } = wall(at)
  const last = lastDay(hours, day)
  let end: number | undefined
  // An opening can start the day before and run past midnight.
  for (let d = day - 1; d <= last; d++) {
    for (const [open, close] of runsOn(hours, d).sort((a, b) => a[0] - b[0]))
      if (open <= (end ?? at) && close > (end ?? at)) end = close
    // Nothing on a later day can start in time to carry it on.
    if (end !== undefined && d > day && campusTime(d + 1, 0).getTime() > end) return end
    if (end === undefined && d >= day) return undefined
  }
  return Infinity
}

export const isOpen = (hours: Hours, at: Date): boolean => closes(hours, at.getTime()) !== undefined

/** When it next opens, if closed, or closes, if open. Nothing when it never does. */
export function nextChange(hours: Hours, at: Date): Date | undefined {
  const now = at.getTime()
  const end = closes(hours, now)
  if (end !== undefined) return end === Infinity ? undefined : new Date(end)
  const { day } = wall(now)
  for (let d = day; d <= lastDay(hours, day); d++) {
    const opens = runsOn(hours, d)
      .map(([open]) => open)
      .filter((open) => open > now)
    if (opens.length) return new Date(Math.min(...opens))
  }
  return undefined
}

/** A campus date, or date and time, in words: "5 January", "5 January at 8:30". */
export function dayText(value: string): string {
  const [, month, date] = value.slice(0, 10).split('-').map(Number)
  const [hour, minute] = [value.slice(11, 13), value.slice(14, 16)]
  return (
    `${date} ${months[month - 1]}` +
    (hour && ` at ${hour === '00' && minute === '00' ? 'midnight' : Number(hour) + ':' + minute}`)
  )
}

/** A moment as a person says it at another: "17:00", "Monday at 8:30", or "4 January at 8:30" from a week on. */
export function timeText(moment: Date, at: Date): string {
  const { day, minute } = wall(moment.getTime())
  const away = day - wall(at.getTime()).day
  const time = minute ? `${Math.floor(minute / 60)}:${two(minute % 60)}` : 'midnight'
  // Midnight tonight and the small hours after it still belong to this evening.
  if (away === 0 || (away === 1 && moment.getTime() - at.getTime() <= 12 * 60 * MINUTE && minute < 360)) return time
  return `${away > 0 && away < 7 ? names[weekdayOf(day)] : dayText(dateOf(day))} at ${time}`
}

/** "Open until 17:00", "Opens at 8:30", "Opens Monday at 8:30", or "Open" or "Closed" where that never changes. */
export function hoursText(hours: Hours, at: Date): string {
  const next = nextChange(hours, at)
  if (isOpen(hours, at)) return next ? 'Open until ' + timeText(next, at) : 'Open'
  if (!next) return 'Closed'
  const text = timeText(next, at)
  return /\bat\b/.test(text) ? 'Opens ' + text : 'Opens at ' + text
}
