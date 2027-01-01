/**
 * What the campus statistics answer and in what shape: the engine (`campusStats.ts`) implements it and
 * the page (`CampusStats.tsx`) reads it. No DOM. Distances follow the walking network the directions use.
 */
import type { FloorLine, Storey, XY } from './indoorLevels'

export const statTargets = {
  washroom: 'Washroom',
  exit: 'Way out',
  lift: 'Lift',
  stairs: 'Stairs',
} as const
export type StatTarget = keyof typeof statTargets

/** `walk` may use stairs. `nosteps` keeps to ramps and lifts, as the directions profile of that name does. */
export type StatProfile = 'walk' | 'nosteps'

/** A place on a floor, in the floor drawing's own metres (x right, z down the plan). */
export interface StatPoint {
  storey: Storey
  at: XY
}

export interface StatPlace extends StatPoint {
  /** The directory's opaque key or the facility room's number, for selecting it and for directions. */
  key: string
  /** Room number as printed, such as 08-155. Doors and lifts may have none. */
  number?: string
  name: string
  /** Two digits, such as 08. */
  building: string
  /** Metres above the floor drawing's zero, when all the entry stops agree. */
  entryHeight?: number
  /** Stairs only: whether the directions climb or descend here. Most of the main building's are closed to them. */
  inDirections?: boolean
}

export interface StatWalk {
  metres: number
  /** Walking time, with the allowance for stairs and lifts that `statPace` states. */
  seconds: number
  /** Storeys travelled on the way, by stairs or lift. */
  floors: number
  /** Lifts ridden. One ride may pass several storeys. */
  lifts: number
  /** The only way there rides a lift whose landing is unconfirmed. Say so beside it. */
  unconfirmedLift?: boolean
  /** Drawn like a route: one line for each stretch on one floor. */
  line: FloorLine[]
}

export interface Nearest extends StatWalk {
  place: StatPlace
  /** A way out only: there is no walk to this one from here without a lift. */
  needsLift?: boolean
}

/** One room's walk to the closest target. `metres` is undefined when the network does not reach one. */
export interface RoomStat extends Partial<Pick<Nearest, 'floors' | 'lifts' | 'unconfirmedLift' | 'needsLift'>> {
  room: StatPlace
  metres?: number
  /** Plan distance between this walk's actual endpoints, only for walks that stay on one storey. */
  straightMetres?: number
  seconds?: number
  nearest?: StatPlace
  /** Second listed washroom or way out, when the map offers another under the same routing rules. */
  next?: Omit<Nearest, 'line' | 'needsLift'>
}

export interface GroupStat {
  /** A building's two digits, or a storey. */
  id: string
  label: string
  rooms: number
  reached: number
  /** Targets of this kind inside the group. */
  targets: number
  median: number
  mean: number
  p90: number
  furthest: RoomStat
}

export interface FurthestPair extends StatWalk {
  from: StatPlace
  to: StatPlace
}

export interface CampusStats {
  /** Every room the figures cover, once each. */
  rooms: readonly StatPlace[]
  /** Storage, plant and equipment spaces. They answer `nearest` and are left out of every figure. */
  others: readonly StatPlace[]
  /** Same-floor level links, including approaches to rooms. Each line runs once in plan metres. */
  levelLinks?(storey: Storey): readonly (readonly XY[])[]
  targets(kind: StatTarget): readonly StatPlace[]
  /**
   * The walk from any point on a floor to the closest targets, each a different place and none the one
   * the point is in. The quickest is first, by the shortest walk to each, as the directions give it.
   * One that needs an unconfirmed lift is given only when no other can be reached. Empty when none can.
   * Undefined when the point is off the floor, behind a wall or too far from the walking network.
   */
  nearest(from: StatPoint, kind: StatTarget, profile: StatProfile, count?: number): Nearest[] | undefined
  /**
   * The room or washroom on the same floor with the shortest walk to it, the point's own included. Undefined when
   * the network reaches none.
   */
  closest(from: StatPoint, profile: StatProfile): Nearest | undefined
  /** The shortest walk from a point to one listed place. Undefined when the network does not join them. */
  walk(from: StatPoint, to: StatPlace, profile: StatProfile): StatWalk | undefined
  /** Every room against its closest target. Cached for each kind and profile. */
  field(kind: StatTarget, profile: StatProfile): readonly RoomStat[]
  group(kind: StatTarget, profile: StatProfile, by: 'building' | 'storey'): GroupStat[]
  /**
   * The two rooms with the longest shortest walk between them that stays indoors: anywhere, within one
   * building (`building`) or without leaving one storey (`storey`).
   */
  furthest(profile: StatProfile, within?: { building?: string; storey?: Storey }): FurthestPair | undefined
}

export { statPace } from '../../lib/routeTools/indoorTiming'
