/** A reading that says the ground itself gives way, kept as an event: the model reads on afterwards as if it had held. */
import type { WatchSample } from '@pgmaps/geo-toolkit/calculations/watch'
import { clock, type TwinCondition, type TwinSite } from './model'

/** Strength over load under this, and the slope slides. */
const HOLDS = 1

/**
 * Hours from now at which a run first takes a slope's factor of safety under 1, or null. It is the hour of the sample,
 * not a point drawn between two: a quake comes and goes inside an hour.
 */
export function failsAt(condition: Pick<TwinCondition, 'metric'>, series: readonly WatchSample[]): number | null {
  if (condition.metric !== 'safety') return null
  return series.find(([time, value]) => time >= 0 && value < HOLDS)?.[0] ?? null
}

/** The clock's hour, with the day where it is not the day of `from`. */
export function hourOn(site: TwinSite, time: number, from: number): string {
  const hour = clock(site, time, 'hour')
  return clock(site, time, 'date') === clock(site, from, 'date') ? hour : `${clock(site, time, 'day')}, ${hour}`
}

/** The same after a verb: "at 13:00", "on Sun 14 at 13:00". */
export const atHour = (site: TwinSite, time: number, from: number) =>
  hourOn(site, time, from)
    .replace(/^(.+), (.+)$/, 'on $1 at $2')
    .replace(/^(?!on )/, 'at ')

/** "Would slide at 13:00", or that it would have slid by the hour shown. */
export const failureWords = (site: TwinSite, fails: number, time: number) =>
  `${time < fails ? 'Would slide' : 'Would have slid'} ${atHour(site, fails, time)}`
/** Its mark on a chart that runs over days. */
export const failureMark = (site: TwinSite, fails: number | null) =>
  fails === null
    ? []
    : [{ time: fails, label: `Would slide, ${clock(site, fails, 'day')}, ${clock(site, fails, 'hour')}` }]
