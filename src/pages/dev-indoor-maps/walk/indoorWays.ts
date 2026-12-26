/**
 * The ways off a floor of the main buildings, for someone who walks there: its doors to the outside, and its stairs and
 * lifts to the other floors. From the network that directions use, with the stairs of the floors' drawings. No DOM, no map.
 */
import type { Floor } from '../campus'
import ground from '../campus-ground.json'
import { campusClimbs, type Climb } from '../climbs'
import { campusShells } from '../closedBuildings'
import { wallDoors, doorSill } from '../exteriorDoors'
import { liftCar } from '../liftCars'
import { storeyElevation } from '../mapFloors'
import { floorOf, planOf, type RouteGraph } from '../routeGraph'
import type { Walking } from '../walking'
import type { FloorDrawing } from './indoorFloor'
import { mainFrame } from './outdoors'
import { settler, stairWells } from './stairWells'

type Spot = [east: number, south: number]
export interface IndoorWay {
  kind: 'door' | 'stairs' | 'lift'
  /** The campus's metres of `part.ts`, and the floor's height above the sea there. */
  at: Spot
  y: number
  to: { floor: Floor | 'outdoors'; at: Spot; y: number }
  label: string
}

const FOOT = 0.3048
/** How far from the middle of a door one stands, on either side. */
const CLEAR = 1
/** A stop of a lift or a stair belongs to the network's point this near to it. */
const NEAR = 3
const floors: readonly string[] = ['B', '1', '2', '3', '4'] satisfies Floor[]
const isFloor = (storey: string): storey is Floor => floors.includes(storey)
const nameOf = (floor: Floor) => (floor === 'B' ? 'the basement' : 'Floor ' + floor)

function spotOf([x, z]: readonly number[]): Spot {
  const [east, south] = mainFrame.put(x, z, 0)
  return [east / mainFrame.metre, south / mainFrame.metre]
}

/** The network's own height of a floor at a place, as parts of a floor are higher or lower than the rest. */
function heights(graph: RouteGraph, floor: Floor) {
  const points = graph.v.flatMap(([x, y, level], i) =>
    floorOf(graph, i) === floor ? [{ at: planOf([x, -y]), height: graph.levels[level][1] * FOOT }] : [],
  )
  return ([x, z]: readonly number[]) => {
    let [best, far] = [storeyElevation(floor) + (floor === '1' ? 1 : 0), NEAR]
    for (const { at, height } of points) {
      const off = Math.hypot(at[0] - x, at[1] - z)
      if (off < far) [best, far] = [ground.floor1 + height, off]
    }
    return best
  }
}

type Drawings = Partial<Record<Floor, FloorDrawing>>
type End = { at: Spot; y: number }
/** Puts an end where a person fits, by the floors' drawings. Without a drawing it stays. */
function settling(drawings: Drawings) {
  return (floor: Floor, [x, z]: readonly number[], y: number): End | undefined => {
    const drawing = drawings[floor]
    if (!drawing) return { at: spotOf([x, z]), y }
    const found = settler(drawing, floor)(x, y - ground.floor1, z)
    return found && { at: spotOf([found[0], found[2]]), y: ground.floor1 + found[1] }
  }
}
type Settle = ReturnType<typeof settling>

/** The label of a way to another floor. */
const goTo = (kind: 'stairs' | 'lift', from: Floor, to: Floor) =>
  `${kind === 'lift' ? 'Take the lift' : 'Go'} ${floors.indexOf(to) > floors.indexOf(from) ? 'up' : 'down'} to ${nameOf(to)}`

/** The stairs that the drawings have. */
const drawnStairs = (drawings: Drawings, floor: Floor) =>
  stairWells(drawings, floor).map(({ lower, upper, foot, head }): IndoorWay => {
    const [here, there, to] = floor === lower ? [foot, head, upper] : [head, foot, lower]
    const end = ([x, h, z]: typeof foot): End => ({ at: spotOf([x, z]), y: ground.floor1 + h })
    return { kind: 'stairs', ...end(here), to: { floor: to, ...end(there) }, label: goTo('stairs', floor, to) }
  })

function climbsFrom(graph: RouteGraph, floor: Floor, settle: Settle): IndoorWay[] {
  const heightOf = new Map<Floor, ReturnType<typeof heights>>()
  const end = (to: Floor, { kind, at: which, stops }: Climb): IndoorWay['to'] | undefined => {
    const stop = stops.find((one) => one.floor === to)!.at
    // In front of a lift's door, not in its car.
    const at = kind === 'lift' && 'lift' in which ? (liftCar(which.lift, to)?.at ?? stop) : stop
    const height = heightOf.get(to) ?? heights(graph, to)
    heightOf.set(to, height)
    const settled = settle(to, at, height(at))
    return settled && { floor: to, ...settled }
  }
  return campusClimbs(graph).flatMap((climb): IndoorWay[] => {
    const reached = climb.stops.flatMap((stop) => (isFloor(stop.floor) ? [stop.floor] : []))
    const here = reached.indexOf(floor)
    if (climb.kind === 'ramp' || here < 0) return []
    return reached.flatMap((to, i): IndoorWay[] => {
      // A lift goes to every floor, a stair to the next one.
      if (i === here || (climb.kind === 'stairs' && Math.abs(i - here) > 1)) return []
      const [from, there] = [end(floor, climb), end(to, climb)]
      if (!from || !there) return []
      const kind = climb.kind === 'lift' ? 'lift' : 'stairs'
      return [{ kind, at: from.at, y: from.y, to: there, label: goTo(kind, floor, to) }]
    })
  })
}

/** The same stair is no further than this from where the network has it. */
const SAME = 6

/**
 * `graph` is the one in the route worker (`readGraph`). Without it there are no lifts. `drawings` are those of
 * `indoorParts`: with them there are all of the stairs, and both ends of every way are where a person fits.
 */
export function indoorWays(network: Walking, floor: Floor, graph?: RouteGraph, drawings: Drawings = {}): IndoorWay[] {
  const settle = settling(drawings)
  const doors = wallDoors(network, campusShells).doors.filter(({ storey }) => storey === floor)
  const stairs = drawnStairs(drawings, floor)
  const climbs = graph ? climbsFrom(graph, floor, settle) : []
  return [
    ...doors.flatMap((door): IndoorWay[] => {
      const { at, out, sill } = door
      const beside = (metres: number) => [at[0] + out[0] * metres, at[1] + out[1] * metres]
      const inside = settle(floor, beside(-CLEAR), ground.floor1 + sill)
      if (!inside) return []
      const to = { floor: 'outdoors' as const, at: spotOf(beside(CLEAR)), y: doorSill(door) }
      return [{ kind: 'door', ...inside, to, label: 'Go outside' }]
    }),
    ...stairs,
    ...climbs.filter(
      ({ kind, at, to }) =>
        kind === 'lift' ||
        !stairs.some((one) => one.to.floor === to.floor && Math.hypot(one.at[0] - at[0], one.at[1] - at[1]) < SAME),
    ),
  ]
}
