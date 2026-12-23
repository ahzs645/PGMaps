/**
 * How often a condition's limit was passed in the years on record. The sums only: `scripts/corridor/record.py` gathers
 * the readings, and RecordSection.tsx shows them. A replay knows the days before its own; what came later is kept apart.
 */
import type { WatchRule } from '@pgmaps/geo-toolkit/calculations/watch'
import { isDrill, reportDay, type TwinCondition, type TwinSite } from './model'

/** Days past a limit that count as one: first day, days it spans, days past, worst reading, days on to the worst. */
export type RawSpell = [start: string, span: number, past: number, peak: number, peakAt: number]
export type RawYear = [year: number, read: number, medium: number, high: number, worst: number | null]
export type Level = 'high' | 'medium'
export interface LimitRecord {
  metric: string
  /** The gauge's or station's number. */
  station: string
  name: string
  limits: Required<Pick<WatchRule, 'direction' | 'high' | 'medium'>>
  from: string
  to: string
  /** Days clear of the limit that end a spell. */
  apart: number
  years: RawYear[]
  /** The limit the spells were counted at. */
  listed: Level
  spells: RawSpell[]
  /** What a public list says happened nearby in a spell, by its first day. */
  followed?: Record<string, string>
  /** The highest moment of each year, where that is published beside the daily means. */
  moments?: [day: string, value: number][]
  /** The same limit against any 24 hours in a row, where the main record is day totals. */
  hourly?: { from: string; spells: RawSpell[] }
}
export interface RecordData {
  records: LimitRecord[]
  /** Pipeline incidents with a natural cause between Hope and Merritt, from the CER's list. */
  incidents: [id: string, day: string][]
}

const DAY = 86_400_000
const dayAfter = (day: string, days: number) => new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10)
/** The day on the station's clock, which keeps standard time all year. */
export const stationDay = (now: number) => new Date(now - 8 * 3_600_000).toISOString().slice(0, 10)

export interface Spell {
  start: string
  end: string
  past: number
  peak: number
  peakDay: string
}
const spellOf = ([start, span, past, peak, peakAt]: RawSpell): Spell => ({
  start,
  end: dayAfter(start, span - 1),
  past,
  peak,
  peakDay: dayAfter(start, peakAt),
})

export const isPast = ({ direction, ...limits }: LimitRecord['limits'], level: Level, value: number) =>
  direction === 'above' ? value >= limits[level] : value <= limits[level]

/** The spells that got past a limit, or null where only the days of each year were counted at it. */
export function spellsAt(record: LimitRecord, level: Level): Spell[] | null {
  if (level === 'medium' && record.listed === 'high') return null
  return record.spells
    .map(spellOf)
    .filter((spell) => level === record.listed || isPast(record.limits, level, spell.peak))
}

/** What was over before the replay's day, and what was under way on it or came after. */
export const splitAt = (spells: readonly Spell[], today: string) => ({
  before: spells.filter((spell) => spell.end < today),
  after: spells.filter((spell) => spell.end >= today),
})

export type YearKind = 'full' | 'part' | 'none'
/** A year is full with nine days in ten read. A quiet part year may have been a loud one. */
export function yearKind([year, read]: readonly [year: number, read: number, ...rest: unknown[]]): YearKind {
  const days = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 366 : 365
  return !read ? 'none' : read >= 0.9 * days ? 'full' : 'part'
}

export interface Tally {
  /** Spells over before the replay's day. Null where only days were counted. */
  times: number | null
  last: Spell | null
  /** Years with any reading up to the replay's day, its own included. */
  years: number
  /** Those of them read only in part: the replay's own year always is. */
  part: number
  /** Years between the first and the replay's with no reading at all. */
  missing: number[]
  /** Full years before the replay's own, and how many of them got past the limit. */
  full: number
  passed: number
  /** Days past the limit in a usual one of those. Null with no full year. */
  daysAYear: number | null
}
export function tally(record: LimitRecord, level: Level, today: string): Tally {
  const own = Number(today.slice(0, 4))
  const known = record.years.filter(([year]) => year <= own)
  const read = known.filter((year) => yearKind(year) !== 'none')
  const full = known.filter((year) => year[0] < own && yearKind(year) === 'full')
  const days = full.map((year) => year[level === 'high' ? 3 : 2])
  const spells = spellsAt(record, level)
  const before = spells && splitAt(spells, today).before
  return {
    times: before && before.length,
    last: before?.at(-1) ?? null,
    years: read.length,
    part: read.filter(([year]) => !full.some((item) => item[0] === year)).length,
    missing: known.filter((year) => yearKind(year) === 'none').map(([year]) => year),
    full: full.length,
    passed: days.filter(Boolean).length,
    daysAYear: full.length ? days.reduce((sum, value) => sum + value, 0) / full.length : null,
  }
}

const monthYear = (day: string) =>
  new Intl.DateTimeFormat('en-CA', { month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(Date.parse(day))
    .replace('.', '')
const some = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString('en-CA')} ${count === 1 ? one : many}`

/** Passed most years: it is told in days a year, not one by one. */
export const isRoutine = ({ passed, full }: Pick<Tally, 'passed' | 'full'>) => full >= 5 && passed / full >= 0.5
/** One plain line on how often a limit was passed, up to the replay's day. */
export function tallyWords(item: Tally): string {
  const inAll = `${some(item.years, 'year')} with readings`
  if (isRoutine(item)) {
    const share = item.passed === item.full ? `every one of ${item.full}` : `${item.passed} of ${item.full}`
    const days = Math.max(1, Math.round(item.daysAYear!))
    return `Passed on about ${some(days, 'day')} a year, in ${share} full years.`
  }
  if (item.times === null)
    return `Passed in ${item.passed} of ${some(item.full, 'full year')}, on ${some(Math.round(item.daysAYear! * item.full), 'day')} in all.`
  if (!item.times) return `Not passed before this replay in ${inAll}.`
  return `Passed ${some(item.times, 'time')} in ${inAll}, last in ${monthYear(item.last!.start)}.`
}

/** `May 29 to Jun 10, 1972`, as the page writes its other dates. */
export function spellDays({ start, end }: Pick<Spell, 'start' | 'end'>): string {
  if (start === end) return reportDay(start)
  if (start.slice(0, 4) !== end.slice(0, 4)) return `${reportDay(start)} to ${reportDay(end)}`
  const last = start.slice(0, 7) === end.slice(0, 7) ? reportDay(end).replace(/^\D+/, '') : reportDay(end)
  return `${reportDay(start).split(',')[0]} to ${last}`
}

/**
 * Pipeline incidents reported from a spell's first day to 30 days after its last, or until the next one starts. The
 * list says when each was reported, not which storm did it.
 */
export function reportsAfter(spell: Spell, all: readonly Spell[], incidents: RecordData['incidents']): number {
  const next = all.find((item) => item.start > spell.start)?.start ?? '9999'
  const until = dayAfter(spell.end, 30)
  return incidents.filter(([, day]) => day >= spell.start && day <= until && day < next).length
}

export interface Match {
  record: LimitRecord
  /** The limit the condition itself goes by, or the one its cause starts at. */
  level: Level
  /** Set where the record is of what drives the condition, not of its own reading. */
  cause?: string
}
/** The record to hold a condition's limit against. Null where nobody has kept one. */
export function recordOf(
  records: readonly LimitRecord[],
  site: Pick<TwinSite, 'stations'>,
  condition: Pick<TwinCondition, 'kind' | 'metric'>,
): Match | null {
  if (isDrill(condition)) return null
  if (condition.kind === 'erosion' || condition.kind === 'river') {
    const record = records.find((item) => item.metric === 'flow')
    if (!record) return null
    return condition.kind === 'river' ? { record, level: 'high' } : { record, level: 'medium', cause: 'river flow' }
  }
  // Rain, wind and dry fuel are all read at the first station of a place.
  const station = site.stations[0]?.id
  const record = records.find((item) => item.metric === condition.metric && item.station === station)
  return record ? { record, level: 'high' } : null
}

/** Why a real condition has no record to go by. Undefined where saying so would not help. */
export function whyNone(condition: Pick<TwinCondition, 'kind' | 'metric'>): string | undefined {
  if (isDrill(condition)) return undefined
  return {
    fire: 'Old fires are on record as a final outline, not by how near the front came to this line hour by hour.',
    slope: 'The factor of safety comes from a model with assumed soil. Nobody has measured it here.',
    digging: 'Only digs that someone found and reported are on record, so there is no telling how often this happens.',
    clearance: 'The gap is known only for the days this line was scanned.',
  }[condition.kind as string]
}
