import { MODES } from './ranges'
import type { Modes } from './measures'
import type { CityJobs, Season } from './types'

/** Someone at an address: how many work there, and the area whose census count they are part of. */
export type Workplace = { area: string; workers: number }

/**
 * Splits each area's jobs among its workplaces. What the known workplaces leave over goes evenly to
 * the area's large public employers, which publish no count; where it has none, or the workplaces
 * hold more than the census found, everything there is scaled to the census. Also returns the jobs in
 * areas with nobody to give them to.
 */
export function placeJobs(jobs: Record<string, number>, known: Workplace[], uncounted: { area: string }[]) {
  const sums = new Map<string, number>()
  for (const { area, workers } of known) sums.set(area, (sums.get(area) ?? 0) + workers)
  const sharing = new Map<string, number>()
  for (const { area } of uncounted) sharing.set(area, (sharing.get(area) ?? 0) + 1)
  const left = (area: string) => Math.max(0, (jobs[area] ?? 0) - (sums.get(area) ?? 0))
  const scale = (area: string) =>
    sharing.has(area) && left(area) > 0 ? 1 : (jobs[area] ?? 0) / Math.max(sums.get(area) ?? 0, 1e-9)
  const unplaced = Object.entries(jobs).reduce(
    (sum, [area, count]) => sum + (sums.get(area) || sharing.has(area) ? 0 : count),
    0,
  )
  return {
    known: known.map(({ area, workers }) => workers * scale(area)),
    uncounted: uncounted.map(({ area }) => left(area) / sharing.get(area)!),
    unplaced,
  }
}

const modeIndex = ({ bus, cycle }: Modes) => MODES.findIndex((modes) => modes.bus === bus && modes.cycle === cycle)

/** Jobs within one of the limits of each block, by any way that counts. */
export const jobsReached = (jobs: CityJobs, season: Season, limit: number, modes: Modes) =>
  jobs.reached[season][jobs.limits.indexOf(limit)][modeIndex(modes)]

export const jobsRange = (jobs: CityJobs, season: Season, limit: number, modes: Modes) =>
  jobs.ranges[season][jobs.limits.indexOf(limit)][modeIndex(modes)]

/** The mean share of the city's jobs someone can reach, counting `people`; null when there is nobody. */
export function meanShare(reached: ArrayLike<number>, people: ArrayLike<number>, total: number) {
  let all = 0
  let sum = 0
  for (let i = 0; i < reached.length; i++) {
    all += people[i]
    sum += people[i] * reached[i]
  }
  return all ? sum / all / total : null
}
