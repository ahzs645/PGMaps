/** The options of a decision sorted, grouped and told apart. Pure. */
import type { TripDecision, TripLink, TripOption } from '@/lib/tripOptions/model'
import type { StayReach } from '@/lib/tripOptions/places'
import type { OptionPrice } from '@/lib/tripOptions/resolve'

export type Sort = 'file' | 'price' | 'total' | 'travel' | 'near' | 'votes'
const SORTS: Record<Exclude<Sort, 'file' | 'near' | 'votes'>, (row: OptionPrice) => number> = {
  price: (row) => row.own,
  total: (row) => row.total,
  travel: (row) => row.travelMinutes,
}

/** What options share when they are rates of one place. */
export const groupOf = (option: TripOption) => option.group ?? '\0' + option.id

/** Rows of one hotel together, each group where its first row falls in the chosen order. */
export function groupRows(
  rows: OptionPrice[],
  sort: Sort,
  far?: Map<string, StayReach>,
  votes: (row: OptionPrice) => number = () => 0,
): OptionPrice[][] {
  const by =
    sort === 'near'
      ? (row: OptionPrice) => far?.get(row.option.id)?.average ?? 1e6
      : sort === 'votes'
        ? (row: OptionPrice) => -votes(row)
        : sort === 'file'
          ? null
          : SORTS[sort]
  const sorted = by ? [...rows].sort((a, b) => by(a) - by(b)) : rows
  const groups = new Map<string, OptionPrice[]>()
  for (const row of sorted) {
    const key = groupOf(row.option)
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  return [...groups.values()]
}

/** Many options told apart by their facts and nowhere on the map: a table with room for them, not a column of cards. */
export const opensWide = ({ options }: TripDecision) =>
  options.length > 4 && options.some(({ facts }) => facts?.length) && !options.some(({ at }) => at)

/** Several places with pictures: looked through one place at a time, not as rows of a table. */
export const showsPlaces = ({ options }: TripDecision) =>
  new Set(options.filter(({ at, photos }) => at && photos?.length).map(groupOf)).size > 2

export interface FactFilter {
  label: string
  values: string[]
}

const MOST_FILTERS = 4

/**
 * The facts that sort the options into a few kinds, such as which meals are included. Known of at least half of them,
 * with short values, and without numbers: an amount or a distance is not a kind.
 */
export function factFilters(options: TripOption[]): FactFilter[] {
  const found = new Map<string, { values: Set<string>; count: number }>()
  for (const { facts } of options)
    for (const [label, value] of facts ?? []) {
      const fact = found.get(label) ?? { values: new Set(), count: 0 }
      fact.values.add(value)
      fact.count += 1
      found.set(label, fact)
    }
  return [...found]
    .filter(
      ([, { values, count }]) =>
        count >= options.length / 2 &&
        values.size > 1 &&
        values.size < 9 &&
        [...values].every((value) => value.length <= 40 && !/\d/.test(value)),
    )
    .slice(0, MOST_FILTERS)
    .map(([label, { values }]) => ({ label, values: [...values] }))
}

export const factOf = (option: TripOption, label: string) => option.facts?.find(([name]) => name === label)?.[1]

/**
 * What goes for a place whichever rate is taken, to say once: most of its rates say it and none says otherwise. A rate
 * added later, such as the one booked, often says only what is its own.
 */
export function sharedFacts(options: TripOption[]): [string, string][] {
  const found = new Map<string, string[]>()
  for (const { facts } of options)
    for (const [label, value] of facts ?? []) found.set(label, [...(found.get(label) ?? []), value])
  return [...found]
    .filter(([, values]) => values.length > options.length / 2 && new Set(values).size === 1)
    .map(([label, [value]]) => [label, value])
}

/** Links of the place and not of one offer: those most of its rates have, as with the facts. */
export function sharedLinks(options: TripOption[]): TripLink[] {
  const all = new Map(options.flatMap(({ links }) => links ?? []).map((link) => [link.url, link]))
  const having = (url: string) => options.filter(({ links }) => links?.some((link) => link.url === url)).length
  return [...all.values()].filter(({ url }) => having(url) > options.length / 2)
}

/** The pictures of a place: those of the rate it opens on, else of the first rate that has any. */
export const placePhotos = (lead: TripOption, options: TripOption[]) =>
  [lead, ...options].find(({ photos }) => photos?.length)?.photos

/** The rate a place opens on: the chosen one, else its first. */
export const leadOf = (rows: OptionPrice[]) => rows.find(({ chosen }) => chosen) ?? rows[0]

export const photosOf = (rows: OptionPrice[]) =>
  placePhotos(
    leadOf(rows).option,
    rows.map(({ option }) => option),
  )

/** What is asked of a rate: the fact wanted under each label, and the day it must still be free to cancel on. */
export interface Wanted {
  kinds: Record<string, string>
  freeOn?: string
}

/** Why a rate does not fit, in the words of its own facts. Nothing when it does. */
export function missesOf(option: TripOption, { kinds, freeOn }: Wanted): string[] {
  const misses = Object.entries(kinds).flatMap(([label, want]) => {
    const has = factOf(option, label)
    return !want || has === want ? [] : [has ?? `${label}: not known`]
  })
  return freeOn && !(option.freeUntil && option.freeUntil >= freeOn) ? [...misses, 'Not free to cancel'] : misses
}

/** Places with no rate that fits, the nearest to fitting first, each with why its best rate does not. */
export function leftOut(groups: OptionPrice[][], wanted: Wanted): { rows: OptionPrice[]; why: string[] }[] {
  return groups
    .map((rows) => ({
      rows,
      why: rows.map(({ option }) => missesOf(option, wanted)).reduce((a, b) => (b.length < a.length ? b : a)),
    }))
    .filter(({ why }) => why.length)
    .sort((a, b) => a.why.length - b.why.length)
}
