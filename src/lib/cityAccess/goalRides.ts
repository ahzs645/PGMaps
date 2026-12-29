import type { Ride } from './buildOrder'

/** A starting point for part of a block's people. */
export type Home = { node: number; block: number; share: number }

/** Somewhere ridden to: one service, or the one place that serves a zone. */
export type Target = {
  service: string
  standard: number
  /** Seconds by calm streets from every node. */
  times: Float64Array
  /** People counted for it in a block, 0 where another place serves them. */
  peopleIn: (block: number) => number
  /** Whether each home is close enough to ride from on any street. */
  near: ArrayLike<number | boolean>
}
type Goal = { services: string[]; quintiles?: number[] }

/** The homes a goal counts, and the rides from them to each of its services. */
export function goalRides(
  goal: Goal,
  homes: Home[],
  quintile: number[],
  targets: Target[],
  /** A service counted in place of another, and how much each counts. */
  { instead = {}, weight = {} }: { instead?: Record<string, string>; weight?: Record<string, number> } = {},
) {
  const counted = homes.flatMap((home, i) =>
    goal.quintiles && !goal.quintiles.includes(quintile[home.block]) ? [] : [i],
  )
  const rides = goal.services.flatMap((named): Ride[] => {
    const id = instead[named] ?? named
    return targets
      .filter(({ service }) => service === id)
      .map(({ times, standard, peopleIn, near }) => ({
        times,
        standard,
        people: counted.map((i) => peopleIn(homes[i].block) * homes[i].share * (weight[id] ?? 1)),
        // Too far to ride on any street is too far for a new link to change.
        near: counted.map((i) => Boolean(near[i])),
      }))
  })
  return { origins: counted.map((i) => homes[i]), rides }
}
