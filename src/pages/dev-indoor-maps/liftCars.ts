/**
 * Where each lift's car is, and the door people enter it by (`lift-doors.json`). The walking network stops at the
 * landing in front of the door, which on a plan reads as a lift that is somewhere else. Measured from the walls of
 * the floor drawings. A lift has one shaft, so its car is in the same place on every floor. No DOM.
 */
import liftDoors from './lift-doors.json'
import type { FloorLine, Storey } from './mapFloors'
import type { JourneyFloors } from './tripShape'

export interface LiftCar {
  lift: string
  floors: string[]
  /** The network's point in front of the door. Nothing where no directions use the lift. */
  at?: number[]
  /** The way a person faces on leaving, in the drawing's x and z. */
  out: number[]
  /** The middle of the doorway. Nothing where the drawings do not settle which side it is on. */
  door?: number[]
  /** How wide the doorway is from wall to wall, and how thick the wall is from there out, in metres. */
  gap?: number
  wall?: number
  /** The middle of the car, and its size across and away from the door, in metres. */
  car: { at: number[]; wide: number; deep: number }
}
export const liftCars: readonly LiftCar[] = liftDoors

export const liftCar = (lift: string, floor: string) =>
  liftCars.find((row) => row.lift === lift && row.floors.includes(floor))

/** The four corners of a car. */
export function carRing({ car: { at, wide, deep }, out }: Pick<LiftCar, 'car' | 'out'>): [number, number][] {
  const size = Math.hypot(out[0], out[1])
  const [x, z] = [out[0] / size, out[1] / size]
  return [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ].map(([a, b]) => [at[0] + (a * deep * x) / 2 - (b * wide * z) / 2, at[1] + (a * deep * z) / 2 + (b * wide * x) / 2])
}

/** The basement's own lines stop a little further from the door than the network does. */
const LANDING = 0.5
type Tip = FloorLine['points'][number]
const liftAt = (floor: Storey, [x, z]: Tip) =>
  liftCars.find((row) => row.at && row.floors.includes(floor) && Math.hypot(row.at[0] - x, row.at[1] - z) < LANDING)

/**
 * A trip's lines carried on through the doors of the lifts it takes, to the middle of each car. Only what is
 * drawn: a step's metres stay those of the walk to the door.
 */
export function intoCars<T extends JourneyFloors>(floors: T): T {
  const { stretches, start, end } = floors
  const into = ({ door, car }: LiftCar, [, , height]: Tip): Tip[] =>
    door ? [door, car.at].map(([x, z]): Tip => [x, z, height]) : []
  /** By a landing on one floor, the way into its car. */
  const ways = new Map<string, Tip[]>()
  const key = (storey: Storey, [x, z]: Tip) => [storey, x, z].join()
  const longer = stretches.map((line) => ({ ...line }))
  stretches.slice(1).forEach((next, i) => {
    const last = stretches[i]
    if (last.storey === next.storey) return
    const [tip, foot] = [last.points[last.points.length - 1], next.points[0]]
    const [a, b] = [liftAt(last.storey, tip), liftAt(next.storey, foot)]
    // The same lift at both ends, so not the stairs beside it.
    if (!a || a.lift !== b?.lift) return
    const [enter, leave] = [into(a, tip), into(b, foot)]
    ways.set(key(last.storey, tip), enter)
    ways.set(key(next.storey, foot), leave)
    longer[i].points = [...longer[i].points, ...enter]
    longer[i + 1].points = [...leave.slice().reverse(), ...longer[i + 1].points]
  })
  if (!ways.size) return floors
  const swap = (line: FloorLine | undefined) => line && (longer[stretches.indexOf(line)] ?? line)
  // The step in the lift is drawn from the landing into the car, and the one after it from the car out.
  let before: Storey | undefined
  const steps = floors.steps.map((line, i) => {
    if (!line) return line
    const { points, arrival, storey } = line
    const tip = points[points.length - 1]
    const enter = ways.get(key(storey, tip))
    const leave = before && before !== storey ? ways.get(key(storey, points[0])) : undefined
    const next = arrival ?? floors.steps.slice(i + 1).find((s) => s)
    before = arrival?.storey ?? storey
    if (enter && next && next.storey !== storey) {
      const foot = arrival && ways.get(key(arrival.storey, arrival.points[0]))
      return {
        ...line,
        points: [tip, ...enter],
        ...(foot && { arrival: { ...arrival, points: [...foot.slice().reverse(), ...arrival.points] } }),
      }
    }
    return leave ? { ...line, points: [...leave.slice().reverse(), ...points] } : line
  })
  return { ...floors, stretches: longer, steps, start: swap(start), end: swap(end) }
}
