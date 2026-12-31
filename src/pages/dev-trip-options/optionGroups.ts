/** The options of a decision sorted, grouped and told apart. Pure. */
import type { TripDecision, TripOption } from '@/lib/tripOptions/model'
import type { StayReach } from '@/lib/tripOptions/places'
import type { OptionPrice } from '@/lib/tripOptions/resolve'

export type Sort = 'file' | 'price' | 'total' | 'travel' | 'near'
const SORTS: Record<Exclude<Sort, 'file' | 'near'>, (row: OptionPrice) => number> = {
  price: (row) => row.own,
  total: (row) => row.total,
  travel: (row) => row.travelMinutes,
}

/** What options share when they are rates of one place. */
export const groupOf = (option: TripOption) => option.group ?? '\0' + option.id

/** Rows of one hotel together, each group where its first row falls in the chosen order. */
export function groupRows(rows: OptionPrice[], sort: Sort, far?: Map<string, StayReach>): OptionPrice[][] {
  const by =
    sort === 'near'
      ? (row: OptionPrice) => far?.get(row.option.id)?.average ?? 1e6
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

/** What is true of every rate of a place, to say once. */
export const sharedFacts = ([first, ...rest]: TripOption[]): [string, string][] =>
  (first.facts ?? []).filter(([label, value]) => rest.every((option) => factOf(option, label) === value))
