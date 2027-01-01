/** Opening hours in words, beside `openHours.ts`, which works out when a place is open. No DOM. */
import {
  parseHours,
  weekdays,
  writeCampusTime,
  type DatedHours,
  type Hours,
  type Span,
  type Weekday,
} from './openHours'

export const dayNames: Record<Weekday, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
}
const months = 'January February March April May June July August September October November December'.split(' ')

/** "8:30", as `hoursText` writes a time. */
const time = (text: string) => (text === '24:00' || text === '00:00' ? 'midnight' : text.replace(/^0/, ''))
export const allDay = ([open, close]: Span) => open === close || (open === '00:00' && close === '24:00')

/** "8:30–12:00, 13:00–16:30", "Open all day" or "Closed". */
export const spansText = (spans: readonly Span[] = []) =>
  !spans.length
    ? 'Closed'
    : spans.length === 1 && allDay(spans[0])
      ? 'Open all day'
      : spans.map(([open, close]) => time(open) + '–' + time(close)).join(', ')

/** "4 January 2027". */
export function dateText(date: string) {
  const [year, month, day] = date.split('-').map(Number)
  return day + ' ' + months[month - 1] + ' ' + year
}
export const datesText = ({ from, to }: Pick<DatedHours, 'from' | 'to'>) =>
  to && to !== from ? dateText(from) + ' to ' + dateText(to) : dateText(from)

const lasts = ({ from, to = from }: DatedHours) => Date.parse(to) - Date.parse(from)
/** The campus's own day at a moment: its hours, and the note where a date has its own. */
export function todayHours(hours: Hours, at: Date): { spans: readonly Span[]; note?: string } {
  const date = writeCampusTime(at).slice(0, 10)
  // The shorter of two counts, as when the engine works out what is open.
  const own = (hours.dates ?? [])
    .filter(({ from, to = from }) => date >= from && date <= to)
    .sort((a, b) => lasts(a) - lasts(b))[0]
  if (own) return own
  return { spans: hours.week[weekdays[(new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7]] ?? [] }
}

/** Days beside each other with the same hours as one row, in the order of the week. */
export function weekRows({ week }: Pick<Hours, 'week'>): { first: Weekday; last: Weekday; spans: Span[] }[] {
  const rows: { first: Weekday; last: Weekday; spans: Span[] }[] = []
  for (const day of weekdays) {
    const spans = week[day] ?? []
    const before = rows.at(-1)
    if (before && JSON.stringify(before.spans) === JSON.stringify(spans)) before.last = day
    else rows.push({ first: day, last: day, spans })
  }
  return rows
}
/** The dates that are not over, soonest first. */
export function comingDates({ dates = [] }: Hours, at: Date): DatedHours[] {
  const today = writeCampusTime(at).slice(0, 10)
  return dates.filter(({ from, to = from }) => to >= today).sort((a, b) => (a.from < b.from ? -1 : 1))
}

const sound = new WeakMap<Hours, Hours | undefined>()
/** The hours if they can be read. While they are typed, a time may still be missing. */
export function readableHours(hours: Hours | undefined): Hours | undefined {
  if (!hours) return undefined
  if (!sound.has(hours)) {
    try {
      sound.set(hours, parseHours(hours))
    } catch {
      sound.set(hours, undefined)
    }
  }
  return sound.get(hours)
}
