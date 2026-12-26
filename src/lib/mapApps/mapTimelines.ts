import {
  buildTimelineBuckets,
  formatTimelineWindow,
  snapToTimelineBucket,
  timelineBucketKey,
  timelineWindow,
  type TimelineBucket,
  type TimelineWindowRange,
} from '@pgmaps/geo-toolkit/calculations/timeline'
import type { MapAppId } from './catalogue'

/**
 * What each map's timeline is: its step, its window choices, the window it opens with, and what its bars
 * count. The web pages and PGMaps Field both read it, so the same date and window give the same records
 * on either. Dates are calendar days written `YYYY-MM-DD`, compared as text: a reader's time zone never
 * moves a record into the next month.
 */

/** Every window ends at the chosen date: "3 mo" at March is January to March. */
export const TIMELINE_ANCHOR = 'end' as const
/** The window that holds every record up to the chosen date. */
export const TO_DATE = -1

export type TimelineStep = 'week' | 'month' | 'year'
export type TimelineChoice = { value: number; label: string }
export type MapTimeline = {
  step: TimelineStep
  /** Window lengths in steps, or `TO_DATE`. Empty when the map shows one date at a time. */
  windows: readonly TimelineChoice[]
  /** The window a map opens with. Its opening date is always the latest with records. */
  opening: number
  /** What the bars count. */
  counts: string
  /** What the map shows for the window, for the reader. */
  shows: string
  /** Label for the change from the bar before, on the maps that show it. */
  change?: string
}

const unit = { week: 'wk', month: 'mo', year: 'yr' } as const
function windows(step: TimelineStep, ...sizes: number[]): TimelineChoice[] {
  return sizes.map((value) => ({
    value,
    label:
      value === TO_DATE
        ? 'To date'
        : step === 'month' && value % 12 === 0
          ? value / 12 + ' yr'
          : value + ' ' + unit[step],
  }))
}

export const MAP_TIMELINES = {
  food: {
    step: 'month',
    windows: windows('month', 3, 6, 12, 24, TO_DATE),
    opening: 12,
    counts: 'critical violations',
    shows: 'Violations found at inspections in the window. Hazard ratings are as of its last month.',
  },
  icbc: {
    step: 'year',
    windows: windows('year', 1, 2, 5, TO_DATE),
    opening: 1,
    counts: 'crashes',
    shows: 'Crashes reported in the window, added up at each location.',
    change: 'YoY',
  },
  wars: {
    step: 'year',
    windows: windows('year', 1, 2, 5, TO_DATE),
    opening: 1,
    counts: 'reports',
    shows: 'Wildlife collisions recorded in the window.',
    change: 'YoY',
  },
  openLitterMap: {
    step: 'month',
    windows: windows('month', 1, 3, 6, 12, TO_DATE),
    opening: 3,
    counts: 'reports',
    shows: 'Litter reports recorded in the window.',
  },
  water: {
    step: 'month',
    windows: windows('month', 1, 12, 60, TO_DATE),
    opening: 12,
    counts: 'samples',
    shows: 'Water systems with a sample taken in the window.',
  },
  crime: {
    step: 'month',
    windows: windows('month', 1, 3, 6, TO_DATE),
    opening: 1,
    counts: 'incidents',
    shows: 'Incidents reported in the window.',
  },
  drought: {
    step: 'week',
    windows: windows('week', 1, 2, 4, TO_DATE),
    opening: 1,
    counts: 'basin reports',
    shows: 'The highest level reported for each basin in the window.',
  },
  // CANUE publishes values already summarized for a year or a month, so a longer window has no meaning.
  canue: {
    step: 'year',
    windows: [],
    opening: 1,
    counts: 'areas with values',
    shows: 'The values published for the date.',
  },
  assessment: {
    step: 'year',
    windows: [],
    opening: 1,
    counts: 'average assessed',
    shows: 'Total assessed value on each roll.',
    change: 'YoY',
  },
} as const satisfies Partial<Record<MapAppId, MapTimeline>>

export type TimelineMapId = keyof typeof MAP_TIMELINES
export const mapTimeline = (id: TimelineMapId): MapTimeline => MAP_TIMELINES[id]
export const hasTimeline = (id: MapAppId | undefined): id is TimelineMapId => !!id && id in MAP_TIMELINES

const two = (n: number) => String(n).padStart(2, '0')
/** A local date's calendar day. */
export const dayOf = (date: Date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
/** Local midnight at the start of a calendar day. */
export function dateOf(day: string) {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date)
}
const lastOfMonth = (year: number, month: number) => dayOf(new Date(year, month, 0))

/** Both ends included. An empty `from` reaches back to the first record. */
export type Span = { from: string; to: string }
/** The days a window covers when it ends at the step holding `day`. */
export function timelineSpan(step: TimelineStep, day: string, size: number): Span {
  const start = snapToTimelineBucket(dateOf(day), step)
  const back = size === TO_DATE ? 0 : Math.max(1, size) - 1
  const year = start.getFullYear()
  const month = start.getMonth()
  const date = start.getDate()
  const from = size === TO_DATE ? '' : undefined
  if (step === 'year') return { from: from ?? `${year - back}-01-01`, to: `${year}-12-31` }
  if (step === 'month')
    return { from: from ?? dayOf(new Date(year, month - back, 1)), to: lastOfMonth(year, month + 1) }
  return { from: from ?? dayOf(new Date(year, month, date - back * 7)), to: dayOf(new Date(year, month, date + 6)) }
}
/** A record without a day is outside every window. */
export const inSpan = (day: string | null | undefined, { from, to }: Span) => !!day && day >= from && day <= to
/** The same test for records dated only by their year. */
export const yearInSpan = (year: number, { from, to }: Span) =>
  year >= (Number(from.slice(0, 4)) || 0) && year <= Number(to.slice(0, 4))

/** The first and last days with records. */
export function timelineRange(days: Iterable<string | null | undefined>): Span | undefined {
  let from = ''
  let to = ''
  for (const day of days) {
    if (!day) continue
    if (!from || day < from) from = day
    if (day > to) to = day
  }
  return from ? { from, to } : undefined
}

/** Records counted under the same keys as the timeline's bars. */
export function countTimeline<T>(
  step: TimelineStep,
  rows: Iterable<T>,
  dayOfRow: (row: T) => string | null | undefined,
  weight: (row: T) => number = () => 1,
) {
  const keys = new Map<string, string>()
  const counts = new Map<string, number>()
  for (const row of rows) {
    const day = dayOfRow(row)
    if (!day) continue
    let key = keys.get(day)
    if (!key) keys.set(day, (key = timelineBucketKey(dateOf(day), step)))
    counts.set(key, (counts.get(key) ?? 0) + weight(row))
  }
  return counts
}

export const timelineBuckets = (step: TimelineStep, { from, to }: Span): TimelineBucket[] =>
  buildTimelineBuckets({ start: dateOf(from), end: dateOf(to), granularity: step })

/** The date an address holds: `2024`, `2024-03`, or the day a week starts. */
export function encodeTimelineDate(step: TimelineStep, day: string) {
  if (step === 'week') return dayOf(snapToTimelineBucket(dateOf(day), 'week'))
  return day.slice(0, step === 'year' ? 4 : 7)
}

/** The last day an address's date names, or undefined when it is not a date. */
function dayNamed(raw: string | null | undefined) {
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(raw ?? '')
  if (!match) return
  const [year, month, date] = match.slice(1).map(Number)
  if (!match[2]) return `${match[1]}-12-31`
  if (month < 1 || month > 12) return
  const last = lastOfMonth(year, month)
  if (!match[3]) return last
  return date >= 1 && match[0] <= last ? match[0] : undefined
}

/** The step an address's date asks for, by its first day, kept inside the record. No date, or one that
 * cannot be read, is the latest step with records. */
export function resolveTimelineDay(step: TimelineStep, raw: string | null | undefined, { from, to }: Span) {
  const asked = dayNamed(raw) ?? to
  return dayOf(snapToTimelineBucket(dateOf(asked < from ? from : asked > to ? to : asked), step))
}

/** The window an address asks for, or the map's opening one when it has no such choice. */
export function knownWindow(id: TimelineMapId, size: number | undefined) {
  const { windows, opening } = mapTimeline(id)
  return size !== undefined && windows.some(({ value }) => value === size) ? size : opening
}

type Reader = { get: (key: string) => string | null }
type Writer = { set: (key: string, value: string) => void; delete: (key: string) => void }
/** `date` is '' when the address names none. A map with a date opens its timeline there. */
export type TimelineLink = { date: string; window: number }

/** The names two maps used before every timeline shared `date` and `window`. Old links still open. */
const OLD_NAMES: Partial<Record<TimelineMapId, readonly string[]>> = {
  food: ['months', 'violationTimeline'],
  assessment: ['assessmentYear'],
}
function windowNamed(id: TimelineMapId, params: Reader) {
  const raw = params.get('window')
  if (raw === 'all') return TO_DATE
  if (raw) return /^\d{1,3}$/.test(raw) ? Number(raw) : undefined
  if (id !== 'food') return
  const months = params.get('months')?.trim()
  if (params.get('violationTimeline') === 'cumulative' || months === '0') return TO_DATE
  return months ? Number(months) : undefined
}

/** Every map keeps its timeline in `date` and `window` (`all` is every record up to the date). */
export function readTimelineLink(id: TimelineMapId, params: Reader): TimelineLink {
  const date = params.get('date') ?? (id === 'assessment' ? params.get('assessmentYear') : null) ?? ''
  return { date: dayNamed(date) ? date : '', window: knownWindow(id, windowNamed(id, params)) }
}
/** What to write for a timeline, by name; null clears a name. The map's opening window is left out. */
export function timelineParams(id: TimelineMapId, link?: TimelineLink): Record<string, string | null> {
  const size = link && link.window !== mapTimeline(id).opening ? link.window : undefined
  return {
    date: link?.date || null,
    window: size === undefined ? null : size === TO_DATE ? 'all' : String(size),
    ...Object.fromEntries((OLD_NAMES[id] ?? []).map((name) => [name, null])),
  }
}
/** Without a link, clears the timeline from the address. */
export function writeTimelineLink(id: TimelineMapId, params: Writer, link?: TimelineLink) {
  for (const [name, value] of Object.entries(timelineParams(id, link))) {
    if (value) params.set(name, value)
    else params.delete(name)
  }
}

export type TimelineView = {
  step: TimelineStep
  buckets: TimelineBucket[]
  index: number
  /** The buckets the window covers. */
  range: TimelineWindowRange
  span: Span
  /** The date as an address holds it. */
  date: string
}
/** Everything a timeline draws and a map filters by, for one choice of date and window. */
export function timelineView(step: TimelineStep, buckets: TimelineBucket[], range: Span, link: TimelineLink) {
  const day = resolveTimelineDay(step, link.date, range)
  const key = timelineBucketKey(dateOf(day), step)
  const index = Math.max(
    0,
    buckets.findIndex((bucket) => bucket.key === key),
  )
  return {
    step,
    buckets,
    index,
    range: timelineWindow(buckets.length, index, link.window === TO_DATE ? 'cumulative' : link.window, TIMELINE_ANCHOR),
    span: timelineSpan(step, day, link.window),
    date: encodeTimelineDate(step, day),
  } satisfies TimelineView
}
export const timelineLabel = ({ buckets, range, step }: TimelineView, window: number, compact = false) =>
  formatTimelineWindow(buckets, range, { cumulative: window === TO_DATE, compact, granularity: step })
