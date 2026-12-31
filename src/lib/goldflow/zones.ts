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

/**
 * Where zones begin and end, metres along the creek: equal ones, or the same moved downstream by `shift`, which
 * leaves a short zone at each end.
 */
export function evenEdges(length: number, count = ZONES, shift = 0): number[] {
  const each = length / count
  const moved = ((shift % each) + each) % each
  const inner = Array.from({ length: count }, (_, zone) => zone * each + moved)
  return [...(moved > 0 ? [0] : []), ...inner, length]
}

/** The zone a place is in. */
export function zoneAt(edges: readonly number[], along: number): number {
  let low = 0
  let high = edges.length - 1
  while (high - low > 1) {
    const middle = (low + high) >> 1
    if (along < edges[middle]) high = middle
    else low = middle
  }
  return low
}

/** What became of each grain between two days, small enough to keep for many runs and count again in other zones. */
export interface Outcome {
  /** Metres along the creek on the first day, or NaN for a grain not in the group. */
  start: Float32Array
  /** The same on the second day, or NaN for a grain not at rest. */
  end: Float32Array
  /** 1 for a grain of the group that never moved. */
  stayed: Uint8Array
}

/** Both days are counted from 0. */
export function outcomeOf(run: StorageRun, first: number, second: number): Outcome {
  const [start, end] = [new Float32Array(run.count).fill(NaN), new Float32Array(run.count).fill(NaN)]
  const stayed = new Uint8Array(run.count)
  for (let grain = 0; grain < run.count; grain++) {
    const [a, b] = [first * run.count + grain, second * run.count + grain]
    const [from, to] = [eligible(run, a), eligible(run, b)]
    if (from) start[grain] = run.along[a]
    if (to) end[grain] = run.along[b]
    if (from && to && run.restarts[a] === run.restarts[b]) stayed[grain] = 1
  }
  return { start, end, stayed }
}

export function zonesOf({ start, end, stayed }: Outcome, edges: readonly number[]): Zone[] {
  const found: Zone[] = edges.slice(1).map((to, zone) => ({
    from: edges[zone],
    to,
    group: 0,
    stayed: 0,
    reworked: 0,
    departed: 0,
    arrived: 0,
  }))
  for (let grain = 0; grain < start.length; grain++) {
    const from = Number.isNaN(start[grain]) ? -1 : zoneAt(edges, start[grain])
    const to = Number.isNaN(end[grain]) ? -1 : zoneAt(edges, end[grain])
    if (from >= 0) {
      found[from].group++
      if (stayed[grain]) found[from].stayed++
      else if (to === from) found[from].reworked++
      else found[from].departed++
    }
    if (to >= 0 && to !== from) found[to].arrived++
  }
  return found
}

/** The zones between two days, both counted from 0. */
export const zonesBetween = (run: StorageRun, edges: readonly number[], first: number, second: number): Zone[] =>
  zonesOf(outcomeOf(run, first, second), edges)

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
