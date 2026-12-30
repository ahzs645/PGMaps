/** What became of one grain of a storage run, and which grains are worth a look. Free of DOM access. */
import { atRest, RESTS, type StorageRun } from './storage'

/** A time a grain lay in one place, from the end of one day to the end of another. Days are counted from 0. */
export interface Stay {
  from: number
  to: number
  /** Metres along the creek. */
  along: number
  /** Metres of gravel over it: when it was first seen there, and the least and most since. */
  first: number
  least: number
  most: number
  /** Days it lay uncovered at the day's end. */
  bare: number
  /** What it did next: still there on the last day, moved on, or left the creek. */
  then: 'stayed' | 'moved' | 'gone'
}

const GONE = RESTS.indexOf('exited')

/** One grain's stays, in order. A stop and start again within a day is not seen: the run keeps the end of each day. */
export function staysOf(run: StorageRun, grain: number): Stay[] {
  const stays: Stay[] = []
  let restarts = -1
  for (let day = 0; day < run.days; day++) {
    const at = day * run.count + grain
    if (!atRest(run.rest[at])) {
      restarts = -1
      continue
    }
    const cover = run.cover[at]
    const last = stays.at(-1)
    if (last && restarts === run.restarts[at]) {
      last.to = day
      last.least = Math.min(last.least, cover)
      last.most = Math.max(last.most, cover)
      if (cover <= 0) last.bare++
    } else
      stays.push({
        from: day,
        to: day,
        along: run.along[at],
        first: cover,
        least: cover,
        most: cover,
        bare: cover <= 0 ? 1 : 0,
        then: 'stayed',
      })
    restarts = run.restarts[at]
  }
  for (const stay of stays)
    if (stay.to < run.days - 1) stay.then = run.rest[(stay.to + 1) * run.count + grain] === GONE ? 'gone' : 'moved'
  return stays
}

/** By day: the gravel over a grain in metres, or null while it is not at rest. */
export const coverOf = (run: StorageRun, grain: number): (number | null)[] =>
  Array.from({ length: run.days }, (_, day) => {
    const at = day * run.count + grain
    return atRest(run.rest[at]) ? run.cover[at] : null
  })

export const STANDOUTS = [
  { id: 'buried', label: 'Longest under gravel' },
  { id: 'freed', label: 'Moved after longest under gravel' },
  { id: 'covers', label: 'Covered and bared most often' },
  { id: 'moves', label: 'Moved on most often' },
  { id: 'far', label: 'Furthest down, not gone' },
] as const
export type StandoutId = (typeof STANDOUTS)[number]['id']

/** The grain that did each thing most, among those that travelled. The lowest number wins a tie. */
export function standouts(run: StorageRun): Record<StandoutId, number | null> {
  const best = new Map<StandoutId, { grain: number; score: number }>()
  const offer = (id: StandoutId, grain: number, score: number) => {
    if (score > (best.get(id)?.score ?? 0)) best.set(id, { grain, score })
  }
  const last = (run.days - 1) * run.count
  for (let grain = 0; grain < run.count; grain++) {
    if (!run.travelled[last + grain]) continue
    /** Days under gravel in this stay, the most in any, and the most in one it then left. */
    let [under, longest, left, changes] = [0, 0, 0, 0]
    for (let day = 0; day < run.days; day++) {
      const at = day * run.count + grain
      const before = at - run.count
      const same =
        day > 0 && atRest(run.rest[at]) && atRest(run.rest[before]) && run.restarts[at] === run.restarts[before]
      const covered = atRest(run.rest[at]) && run.cover[at] > 0
      if (same) {
        if (covered !== run.cover[before] > 0) changes++
      } else {
        left = Math.max(left, under)
        under = 0
      }
      if (covered) under++
      longest = Math.max(longest, under)
    }
    offer('buried', grain, longest)
    offer('freed', grain, left)
    offer('covers', grain, changes)
    offer('moves', grain, run.restarts[last + grain])
    if (run.rest[last + grain] !== GONE) offer('far', grain, run.along[last + grain])
  }
  return Object.fromEntries(STANDOUTS.map(({ id }) => [id, best.get(id)?.grain ?? null])) as Record<
    StandoutId,
    number | null
  >
}

/** A grain at rest between two places on day `first` that never moved again, the one most often under gravel. */
export function stayerBetween(run: StorageRun, first: number, from: number, to: number): number | null {
  const last = (run.days - 1) * run.count
  let best: { grain: number; under: number } | null = null
  for (let grain = 0; grain < run.count; grain++) {
    const at = first * run.count + grain
    if (!run.travelled[at] || !atRest(run.rest[at]) || run.along[at] < from || run.along[at] >= to) continue
    if (!atRest(run.rest[last + grain]) || run.restarts[last + grain] !== run.restarts[at]) continue
    let under = 0
    for (let day = first; day < run.days; day++) if (run.cover[day * run.count + grain] > 0) under++
    if (!best || under > best.under) best = { grain, under }
  }
  return best && best.grain
}
