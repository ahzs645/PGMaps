/**
 * The ways off a floor, for someone who walks there: its doors to the outside, and its stairs and
 * lifts to the other floors. From the network that directions use, with the stairs of the floors' drawings. No DOM, no map.
 */
import type { Floor } from '../campus'
import ground from '../campus-ground.json'
import { campusClimbs, type Climb } from '../climbs'
import { campusShells } from '../closedBuildings'
import { lookOf } from '../doorShapes'
import { wallDoors, doorSill } from '../exteriorDoors'
import { facilityDoors } from '../facilityDoors'
import { connections, type FacilityLevel } from '../facilityRoutes'
import { liftCar } from '../liftCars'
import { storeyElevation, storeyName, venueOf, type Storey } from '../mapFloors'
import { floorOf, planOf, type RouteGraph } from '../routeGraph'
import type { Walking } from '../walking'
import type { Drawings } from './indoorFloor'
import { settler, stairWells } from './stairWells'
import { slabOf, storeysWith, zeroOf } from './storeys'
import { isLevel } from './venueFloor'
import { campusSpot } from './venueFrames'

type Spot = [east: number, south: number]
export interface IndoorWay {
  kind: 'door' | 'stairs' | 'lift'
  /** The campus's metres of `part.ts`, and the floor's height above the sea there. */
  at: Spot
  y: number
  to: { floor: Storey | 'outdoors'; at: Spot; y: number }
  label: string
  /** Only out: `waysIn` leaves it away. */
  exit?: true
}

const FOOT = 0.3048
/** How far from the middle of a door one stands, on either side. */
const CLEAR = 1
/** A stop of a lift or a stair belongs to the network's point this near to it. */
const NEAR = 3
const floors: readonly string[] = ['B', '1', '2', '3', '4'] satisfies Floor[]
const isFloor = (storey: string): storey is Floor => floors.includes(storey)
/**
 * The Canfor Theatre goes up through a storey: Floor 2 has the way in to its stage and Floor 3 those behind its back
 * row, and each floor's drawing has all of its rows. So who comes to the other end goes on in the other drawing, on
 * the same spot. In the drawings' own metres.
 */
const theatre = [
  { from: '2', to: '3', h: 9.1, at: [-7.4, 109.1] },
  { from: '2', to: '3', h: 9.1, at: [-33.7, 119.6] },
  { from: '3', to: '2', h: 4.4, at: [-12.3, 122.3] },
  { from: '3', to: '2', h: 4.4, at: [-21.5, 124.9] },
] as const

const nameOf = (floor: Storey) => {
  if (floor === 'B') return 'the basement'
  return (venueOf(floor) === '14' ? 'the ' : '') + storeyName(floor)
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

const onLanding = new Set(facilityDoors.filter(({ up }) => up).map(({ id }) => id))

type End = { at: Spot; y: number }
/** Puts an end where a person fits, by the floors' drawings. Without a drawing it stays. */
function settling(drawings: Drawings) {
  return (floor: Storey, [x, z]: readonly number[], y: number): End | undefined => {
    const drawing = drawings[floor]
    const venue = venueOf(floor)
    if (!drawing) return { at: campusSpot(venue, [x, z]), y }
    const found = settler(drawing, floor)(x, y - zeroOf(floor), z)
    return found && { at: campusSpot(venue, [found[0], found[2]]), y: zeroOf(floor) + found[1] }
  }
}
type Settle = ReturnType<typeof settling>

/** The label of a way to another floor. */
const goTo = (kind: 'stairs' | 'lift', from: Storey, to: Storey) => {
  const order = storeysWith(from)
  return `${kind === 'lift' ? 'Take the lift' : 'Go'} ${order.indexOf(to) > order.indexOf(from) ? 'up' : 'down'} to ${nameOf(to)}`
}

/** The stairs that the drawings have. */
const drawnStairs = (drawings: Drawings, floor: Floor) =>
  stairWells(drawings, floor).map(({ lower, upper, foot, head }): IndoorWay => {
    const [here, there, to] = floor === lower ? [foot, head, upper] : [head, foot, lower]
    const end = ([x, h, z]: typeof foot): End => ({ at: campusSpot('main', [x, z]), y: ground.floor1 + h })
    return { kind: 'stairs', ...end(here), to: { floor: to, ...end(there) }, label: goTo('stairs', floor, to) }
  })

const throughTheatre = (floor: Storey) =>
  theatre.flatMap(({ from, to, h, at }): IndoorWay[] => {
    const here: End = { at: campusSpot('main', at), y: ground.floor1 + h }
    return from === floor
      ? [{ kind: 'stairs', ...here, to: { floor: to, ...here }, label: goTo('stairs', from, to) }]
      : []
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

/** The stairs and the lift of the Northern Sport Centre and the Forestry Laboratory. */
function connectionsFrom(level: FacilityLevel, settle: Settle): IndoorWay[] {
  const end = (to: FacilityLevel, id: string) => {
    const way = connections(to).find((one) => one.id === id)
    return way && settle(to, way.at, zeroOf(to) + slabOf(to))
  }
  /** Each climb with the levels that it stops at. A lift goes to all of them, though each part of it is its own. */
  const lift = storeysWith(level).flatMap((to) =>
    isLevel(to)
      ? connections(to).flatMap(({ id, kind }) => (kind === 'elevator' && to !== level ? [{ to, id }] : []))
      : [],
  )
  const [own] = connections(level).filter(({ kind }) => kind === 'elevator')
  const lifts = lift.filter(({ to }, i) => own && lift.findIndex((one) => one.to === to) === i)
  const stairs = connections(level).flatMap(({ id, kind, to }) =>
    kind === 'stairs' && isLevel(to as Storey) ? [{ to: to as FacilityLevel, id }] : [],
  )
  const ways = (kind: 'stairs' | 'lift', climbs: typeof lifts) =>
    climbs.flatMap(({ to, id }): IndoorWay[] => {
      const [here, there] = [end(level, kind === 'lift' ? own.id : id), end(to, id)]
      return here && there ? [{ kind, ...here, to: { floor: to, ...there }, label: goTo(kind, level, to) }] : []
    })
  return [...ways('stairs', stairs), ...ways('lift', lifts)]
}

/** The same stair is no further than this from where the network has it. */
const SAME = 6

/**
 * `graph` is the one in the route worker (`readGraph`). Without it there are no lifts. `drawings` are those of
 * `indoorParts`: with them there are all of the stairs, and both ends of every way are where a person fits.
 */
export function indoorWays(network: Walking, floor: Storey, graph?: RouteGraph, drawings: Drawings = {}): IndoorWay[] {
  const settle = settling(drawings)
  const doors = wallDoors(network, campusShells).doors.filter(({ storey }) => storey === floor)
  const venue = venueOf(floor)
  const stairs = isLevel(floor) ? connectionsFrom(floor, settle) : drawnStairs(drawings, floor)
  const climbs = graph && !isLevel(floor) ? climbsFrom(graph, floor, settle) : []
  return [
    ...doors.flatMap((door): IndoorWay[] => {
      const { at, out, sill, exit } = door
      const { out: porch = 0, shift = 0 } = lookOf(door)
      const beside = (metres: number, aside = 0) => [
        at[0] + out[0] * metres + out[1] * aside,
        at[1] + out[1] * metres - out[0] * aside,
      ]
      // A stair's landing has the size of its plate, and only the floors are looked through for room.
      const inside = onLanding.has(door.id)
        ? { at: campusSpot(venue, beside(-CLEAR, shift)), y: zeroOf(floor) + sill }
        : settle(floor, beside(-CLEAR, shift), zeroOf(floor) + sill)
      if (!inside) return []
      // The glass of 03-1052's porch stands well in front of the drawing's door.
      const to = { floor: 'outdoors' as const, at: campusSpot(venue, beside(porch + CLEAR, shift)), y: doorSill(door) }
      return [{ kind: 'door', ...inside, to, label: 'Go outside', ...(exit && { exit }) }]
    }),
    ...stairs,
    ...throughTheatre(floor),
    ...climbs.filter(
      ({ kind, at, to }) =>
        kind === 'lift' ||
        !stairs.some((one) => one.to.floor === to.floor && Math.hypot(one.at[0] - at[0], one.at[1] - at[1]) < SAME),
    ),
  ]
}
