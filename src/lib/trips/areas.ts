/** The parts of the world a trip is in, from where its stops are: a trip holds no city names. Pure and DOM-free. */
import { haversineKm } from '../geo'
import { tripStops, type Trip, type TripStop } from './model'

/** Stops this close belong together, and so does whatever is this close to one of them. */
export const AREA_REACH_KM = 40

export interface TripArea {
  /** The stop nearest to its middle, which it is called by. */
  name: string
  /** The ids of its stops, in the order of the trip. */
  stops: string[]
}

type Placed = TripStop & { at: [number, number] }
const apart = (a: readonly number[], b: readonly number[]) => haversineKm(a[1], a[0], b[1], b[0])

/** The areas of a trip in the order it reaches them. Stops that are not on the map are in none. */
export function tripAreas(trip: Trip): TripArea[] {
  let groups: Placed[][] = []
  for (const stop of tripStops(trip)) {
    if (!stop.at) continue
    const placed = stop as Placed
    const joined = groups.filter((group) => group.some(({ at }) => apart(at, placed.at) <= AREA_REACH_KM))
    // A stop between two areas makes them one, in the place of the first.
    const whole = [...joined.flat(), placed]
    groups = joined.length
      ? groups.flatMap((group) => (group === joined[0] ? [whole] : joined.includes(group) ? [] : [group]))
      : [...groups, whole]
  }
  const order = new Map(tripStops(trip).map(({ id }, index) => [id, index]))
  return groups.map((group) => {
    const middle = [0, 1].map((axis) => group.reduce((sum, { at }) => sum + at[axis], 0) / group.length)
    const nearest = group.reduce((a, b) => (apart(b.at, middle) < apart(a.at, middle) ? b : a))
    return {
      name: nearest.name,
      stops: group.map(({ id }) => id).sort((a, b) => order.get(a)! - order.get(b)!),
    }
  })
}
