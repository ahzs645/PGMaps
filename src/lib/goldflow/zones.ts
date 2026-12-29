/**
 * What stayed put, counted along the creek. A grain belongs to the group of a day if it had travelled and was at rest
 * at that day's end, and leaves the group for good the next time it moves, even if it settles back in the same place.
 * Definitions from goldflow's studies/wingdam/CYCLES.md (see `network.ts`). Free of DOM access.
 */
import { atRest, RESTS, type StorageRun } from './storage'

export interface Zone {
  /** Metres along the creek. */
  from: number
  to: number
  /** In the group on the first day. */
  group: number
  /** Of those, never moved by the second day. */
  stayed: number
  /** Moved, and at rest in this zone again. */
  reworked: number
  /** Moved, and no longer at rest here. */
  departed: number
  /** At rest here on the second day, but not in this zone's group. */
  arrived: number
}

export const ZONES = 20
const eligible = (run: StorageRun, at: number) => atRest(run.rest[at]) && run.travelled[at] === 1

/** The zones between two days, both counted from 0. */
export function zonesBetween(run: StorageRun, length: number, first: number, second: number, zones = ZONES): Zone[] {
  const found: Zone[] = Array.from({ length: zones }, (_, zone) => ({
    from: (length * zone) / zones,
    to: (length * (zone + 1)) / zones,
    group: 0,
    stayed: 0,
    reworked: 0,
    departed: 0,
    arrived: 0,
  }))
  const zoneOf = (along: number) => Math.min(zones - 1, Math.max(0, Math.floor((along / length) * zones)))
  for (let grain = 0; grain < run.count; grain++) {
    const [a, b] = [first * run.count + grain, second * run.count + grain]
    const start = eligible(run, a) ? zoneOf(run.along[a]) : -1
    const end = eligible(run, b) ? zoneOf(run.along[b]) : -1
    if (start >= 0) {
      found[start].group++
      if (end >= 0 && run.restarts[a] === run.restarts[b]) found[start].stayed++
      else if (end === start) found[start].reworked++
      else found[start].departed++
    }
    if (end >= 0 && end !== start) found[end].arrived++
  }
  return found
}

/** At the end of each day: grains in each state of `RESTS`, those never moved, and those still where they were on `first`. */
export function inventory(run: StorageRun, first: number) {
  const rests = RESTS.map(() => new Array<number>(run.days).fill(0))
  const neverMoved = new Array<number>(run.days).fill(0)
  const stayed = new Array<number | null>(run.days).fill(null)
  for (let day = 0; day < run.days; day++) {
    let still = 0
    for (let grain = 0; grain < run.count; grain++) {
      const at = day * run.count + grain
      rests[run.rest[at]][day]++
      if (atRest(run.rest[at]) && !run.travelled[at]) neverMoved[day]++
      const then = first * run.count + grain
      if (day >= first && eligible(run, then) && eligible(run, at) && run.restarts[then] === run.restarts[at]) still++
    }
    if (day >= first) stayed[day] = still
  }
  return { rests, neverMoved, stayed }
}

/** The group and those still there, by size. */
export function stayedBySize(run: StorageRun, sizes: number, first: number, second: number) {
  const rows = Array.from({ length: sizes }, () => ({ group: 0, stayed: 0, buried: 0 }))
  for (let grain = 0; grain < run.count; grain++) {
    const [a, b] = [first * run.count + grain, second * run.count + grain]
    if (!eligible(run, a)) continue
    const row = rows[run.size[grain]]
    row.group++
    if (!eligible(run, b) || run.restarts[a] !== run.restarts[b]) continue
    row.stayed++
    if (run.cover[b] > 0) row.buried++
  }
  return rows
}
