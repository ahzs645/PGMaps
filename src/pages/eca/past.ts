/** How a watershed's harvest and fire are sorted by time, for the map, its key, the timeline and the table. */
import { buildTimelineBuckets, type TimelineBucket } from '@pgmaps/geo-toolkit/calculations/timeline'
import { HISTORY_YEAR, remaining, type Basin, type Cohort } from './model'

export type ColourBy = 'type' | 'decade' | 'counts'
export const KIND_COLOURS = { harvest: '#c88522', fire: '#b34639' }

/** One hue from recent to old, in steps wide enough to tell apart. Each shape's grey edge holds the ends against the map. */
const RAMP = ['#6b2f00', '#a5540b', '#d4812e', '#ecb070', '#f8dfc0']
const RECOVERED = '#8a8f98'
export interface Band {
  label: string
  colour: string
  /** The least value in the band: a year, or the percent that still counts. */
  from: number
}
export const DECADE_BANDS: Band[] = [
  ...[2020, 2010, 2000, 1990].map((from, i) => ({ label: `${from}s`, colour: RAMP[i], from })),
  { label: 'Before 1990', colour: RAMP[4], from: -Infinity },
]
export const COUNT_BANDS: Band[] = [
  { label: '75% or more', colour: RAMP[0], from: 75 },
  { label: '50–75%', colour: RAMP[1], from: 50 },
  { label: '25–50%', colour: RAMP[2], from: 25 },
  { label: 'Under 25%', colour: RAMP[4], from: Number.MIN_VALUE },
  { label: 'Recovered', colour: RECOVERED, from: -Infinity },
]
const bandOf = (bands: Band[], value: number) => bands.find((band) => value >= band.from)!

export interface Recovery {
  years: number
  fire: number
}
/** The percent of a year's disturbance that still counts as clearcut in a given year. */
export const stillCounts = (row: Pick<Cohort, 'year' | 'kind'>, at: number, recovery: Recovery) =>
  100 * remaining(row, at, recovery.years, recovery.fire)

export function colourOf(row: Cohort, by: ColourBy, at: number, recovery: Recovery) {
  if (by === 'decade') return bandOf(DECADE_BANDS, row.year).colour
  if (by === 'counts') return bandOf(COUNT_BANDS, stillCounts(row, at, recovery)).colour
  return row.kind === 'fire' ? KIND_COLOURS.fire : KIND_COLOURS.harvest
}

const decadeOf = (year: number) => Math.floor(year / 10) * 10

/** The decades from the first event to the end of the history. */
export function decades(basin: Basin): TimelineBucket[] {
  const first = Math.min(HISTORY_YEAR, ...basin.rows.map((r) => r.year))
  return buildTimelineBuckets({
    start: new Date(decadeOf(first), 0, 1),
    end: new Date(HISTORY_YEAR, 0, 1),
    granularity: 'decade',
  })
}

export interface DecadeRow {
  decade: number
  harvest: number
  fire: number
  /** Equivalent hectares that still count in the year asked about. */
  counts: number
}
/** Hectares harvested and burned in each decade that has any, newest first, and what of them still counts. */
export function byDecade(basin: Basin, at: number, recovery: Recovery): DecadeRow[] {
  const rows = new Map<number, DecadeRow>()
  for (const r of basin.rows) {
    const decade = decadeOf(r.year)
    const row = rows.get(decade) ?? { decade, harvest: 0, fire: 0, counts: 0 }
    row[r.kind === 'fire' ? 'fire' : 'harvest'] += r.ha
    row.counts += (r.ha * stillCounts(r, at, recovery)) / 100
    rows.set(decade, row)
  }
  return [...rows.values()].sort((a, b) => b.decade - a.decade)
}

/** A round top for bars of percentages, so a watershed at 5% is not a sliver on a scale of 100. */
export const barTop = (values: number[]) => {
  const most = Math.max(0, ...values)
  return [5, 10, 20, 30, 40, 50, 75].find((top) => most <= top) ?? 100
}
