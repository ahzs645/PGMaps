import { UNREACHED, type ServiceTimes } from './types'

/** Which ways of getting about count. Cycling can be left out, as for a winter day. */
export type Modes = { walk: boolean; bus: boolean; cycle: boolean }

export const REASONS = ['met', 'walk-link', 'calm-route', 'bus-wait', 'bus-route', 'far', 'no-street'] as const
export type Reason = (typeof REASONS)[number]

/** A walking route is about 30% longer than the straight line. */
const DETOUR = 1.3
/** A direct bus from door to door, with its walk and wait. */
const DIRECT_BUS_KMH = 12

const reached = (minutes: number) => (minutes === UNREACHED ? Infinity : minutes)

/** The quickest of the ways that count, in minutes; `Infinity` when none gets there. */
export function bestMinutes(times: ServiceTimes, block: number, modes: Modes): number {
  return Math.min(
    modes.walk ? reached(times.walk[block]) : Infinity,
    modes.bus ? reached(times.bus[block]) : Infinity,
    modes.cycle ? reached(times.calm[block]) : Infinity,
  )
}

/**
 * The first kind of change to look at where a block misses the standard. Each test asks what would
 * have been enough: a direct path, the same ride without the traffic, the same bus without the wait,
 * a bus that goes there. Screening, not a study.
 */
export function mainReason(
  times: ServiceTimes,
  block: number,
  standard: number,
  modes: Modes,
  walkKmh: number,
): Reason {
  if (bestMinutes(times, block, modes) <= standard) return 'met'
  const km = times.km[block]
  if ([times.walk, times.bus, times.ride].every((column) => column[block] === UNREACHED) && km <= DIRECT_BUS_KMH)
    return 'no-street'
  if (modes.walk && ((km * DETOUR) / walkKmh) * 60 <= standard) return 'walk-link'
  if (modes.cycle && reached(times.ride[block]) <= standard) return 'calm-route'
  if (modes.bus && reached(times.busBest[block]) <= standard) return 'bus-wait'
  if (modes.bus && (km / DIRECT_BUS_KMH) * 60 <= standard) return 'bus-route'
  return 'far'
}

export type Shortfall = {
  people: number
  missing: number
  /** Share of people beyond the standard. */
  rate: number
  /** Mean shortfall as a share of the standard, counting those who meet it as none. */
  depth: number
  /** Mean minutes over the standard among those beyond it. */
  minutesOver: number
}

/**
 * How many miss a standard and by how much: the headcount and gap measures of Foster, Greer and
 * Thorbecke (1984, doi:10.2307/1913475) with the standard as the line. Somewhere that never gets
 * there counts at `limit` minutes, since leaving it out would flatter the worst-served places.
 */
export function shortfall(minutes: ArrayLike<number>, people: ArrayLike<number>, standard: number, limit: number) {
  let total = 0
  let missing = 0
  let over = 0
  for (let i = 0; i < minutes.length; i++) {
    total += people[i]
    if (minutes[i] <= standard) continue
    missing += people[i]
    over += people[i] * (Math.min(minutes[i], limit) - standard)
  }
  return {
    people: total,
    missing,
    rate: total ? missing / total : 0,
    depth: total ? over / standard / total : 0,
    minutesOver: missing ? over / missing : 0,
  } satisfies Shortfall
}

/**
 * Whether a quantity piles up among the more deprived: the concentration index (Kakwani, Wagstaff and
 * van Doorslaer 1997, doi:10.1016/S0304-4076(96)01807-6), twice its weighted covariance with rank over
 * its mean. Ranked most deprived first, so below 0 it falls on more deprived areas. Blocks in the same
 * quintile share the middle of that quintile's rank; quintile 0 (not published) is left out. Null when
 * there is nothing to rank.
 */
export function concentration(values: ArrayLike<number>, people: ArrayLike<number>, quintile: ArrayLike<number>) {
  const sums = [1, 2, 3, 4, 5].map(() => ({ people: 0, value: 0 }))
  for (let i = 0; i < values.length; i++) {
    const row = sums[quintile[i] - 1]
    if (!row) continue
    row.people += people[i]
    row.value += people[i] * values[i]
  }
  const total = sums.reduce((sum, row) => sum + row.people, 0)
  const mean = sums.reduce((sum, row) => sum + row.value, 0) / total
  if (!total || !mean) return null
  let below = 0
  let index = 0
  for (const row of sums.reverse()) {
    const rank = (below + row.people / 2) / total
    index += (row.value / total) * rank
    below += row.people
  }
  return (2 * index) / mean - 1
}
