/**
 * How the campus walking statistics are shown: words, distance classes, room colours and the line on
 * the map. The figures come from the engine (`campusStatsTypes.ts`). No DOM, network or React.
 */
import { quantileSorted } from 'd3'
import type { Nearest, RoomStat, StatPlace, StatProfile, StatTarget, StatWalk } from './campusStatsTypes'
import { statPace } from './campusStatsTypes'
import { storeyName, venueOf, type Frame, type Storey } from './mapFloors'
import type { IndoorLegendEntry } from './presentation'
import { isSportArea, roomLabel } from './roomLabels'
import { intoCars } from './liftCars'
import type { StepMap } from './stepMap'
import { tautFloors } from './tautLine'
import type { JourneyFloors } from './tripShape'
import type { XY } from './walking'

export const metresText = (metres: number) => Math.round(metres).toLocaleString('en-CA') + ' m'
export { timeText } from '../../lib/routeTools/indoorTiming'

/** The figures compare one-second thresholds, so keep the seconds even for walks over a minute. */
export function figureTime(seconds: number) {
  const s = Math.round(seconds)
  return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min' + (s % 60 ? ' ' + (s % 60) + ' s' : '')
}

// Washrooms, doors, lifts and stairs are named for what they are.
const fixture = /washroom|all.gender|entrance$|\blift\b|elevator|stairs?$/i
/** What a place is for. A title the floor labels do not know may be a person's name, so it is left out. */
export function placeUse({ number = '', name, storey }: StatPlace) {
  if (fixture.test(name)) return name
  return roomLabel(number, name, venueOf(storey) !== 'main')
    .text.replace(number, '')
    .replace(/\s+/g, ' ')
    .trim()
}
/** The number on the door. The Sport Centre's open areas have a key in its place, which nobody can look for. */
export const roomNumber = ({ number }: StatPlace) => (number && !isSportArea(number) ? number : undefined)
export const placeName = (place: StatPlace) =>
  [roomNumber(place), placeUse(place)].filter(Boolean).join(' · ') || storeyName(place.storey)
export const placeWhere = ({ storey, building }: Pick<StatPlace, 'storey' | 'building'>) =>
  'Building ' + building + ' · ' + storeyName(storey)
const counted = (count: number, one: string) => count + ' ' + one + (count === 1 ? '' : 's')
export function climbText({ lifts, floors }: Pick<StatWalk, 'lifts' | 'floors'>) {
  if (!floors) return 'Same floor'
  return (lifts ? counted(lifts, 'lift') : 'By stairs') + ', ' + counted(floors, 'floor')
}
/** What to know before setting out on a walk. */
export function cautions({ needsLift, place }: Pick<Partial<Nearest>, 'needsLift' | 'place'>) {
  return [
    needsLift && 'No way there without a lift',
    place?.inDirections === false && 'Stair door, not used in directions',
  ].filter((note) => note !== false && note !== undefined)
}

/** With its article, for a sentence. */
export const aTarget: Record<StatTarget, string> = {
  washroom: 'a washroom',
  exit: 'a way out',
  lift: 'a lift',
  stairs: 'stairs',
}
export const paceNote = `We time the shortest mapped route to each destination. The closest is the one with the lowest estimated time. We allow ${Math.round(statPace.walk * 60)} m a minute, plus ${statPace.stairs} s for each floor by stairs. A lift adds ${statPace.liftWait} s, plus ${statPace.liftStorey} s a floor.`
/** Few of the main building's stairs are on the public network. */
export const liftNote =
  "Most walks between floors take a lift, because few of the main building's stairs are on the public network."
export const exitNote =
  'A way out is a door on the walking network, not a fire exit. In an emergency, follow the posted exit signs.'
/** The Sport Centre's visitor plan names only some of its washrooms and doors. */
export const sportNote = {
  washroom: 'Northern Sport Centre: listed washrooms only.',
  exit: 'Northern Sport Centre: listed doors only.',
}
/** In place of a claim that the way is step-free: nobody has checked it on the ground. */
export const profileName: Record<StatProfile, string> = { walk: 'Any route', nosteps: 'Avoids stairs' }
export const walkKind = (profile: StatProfile) => (profile === 'nosteps' ? 'walk that avoids stairs' : 'walk')

export const roomId = ({ storey, key }: Pick<StatPlace, 'storey' | 'key'>) => storey + '/' + key

export type Reached = RoomStat & { metres: number; seconds: number }
export const reached = (row: RoomStat): row is Reached => row.metres !== undefined && row.seconds !== undefined

export interface Spread {
  /** Furthest first. */
  rooms: Reached[]
  missed: number
  median: number
  medianSeconds: number
  p90: number
  p90Seconds: number
}
export function spreadOf(rows: readonly RoomStat[]): Spread {
  const rooms = rows.filter(reached).sort((a, b) => b.metres - a.metres)
  const metres = rooms.map((r) => r.metres).reverse()
  const seconds = rooms.map((r) => r.seconds).sort((a, b) => a - b)
  return {
    rooms,
    missed: rows.length - rooms.length,
    median: quantileSorted(metres, 0.5) ?? NaN,
    medianSeconds: quantileSorted(seconds, 0.5) ?? NaN,
    p90: quantileSorted(metres, 0.9) ?? NaN,
    p90Seconds: quantileSorted(seconds, 0.9) ?? NaN,
  }
}

// One hue in even steps of lightness. The far end stands out from the surface in either appearance.
// Checked as an ordinal ramp on white and on Coast's dark card.
const ramp = {
  light: ['#74bfb4', '#46a097', '#21807b', '#0c605f', '#043f42'],
  dark: ['#2b706d', '#3b908a', '#5cb3a8', '#8fd6ca', '#c9f3ea'],
}
const missed = { light: '#d3d6d8', dark: '#454d52' }
const STEPS = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200]

/** Round distances shared by the map, its legend and the bars. The last class is open. */
export function distanceClasses(p90: number, dark: boolean) {
  const colours = ramp[dark ? 'dark' : 'light']
  const step = STEPS.find((s) => s * (colours.length - 1) >= p90) ?? STEPS[STEPS.length - 1]
  const last = colours.length - 1
  return {
    step,
    colour: (metres: number) => colours[Math.min(last, Math.floor(metres / step))],
    legend: colours.map(
      (colour, i): IndoorLegendEntry => ({
        id: 'distance-' + i,
        label: i === last ? `Over ${i * step} m` : i ? `${i * step}–${(i + 1) * step} m` : `Under ${step} m`,
        colour,
        symbol: 'area',
      }),
    ),
    missed: missed[dark ? 'dark' : 'light'],
  }
}
export type DistanceClasses = ReturnType<typeof distanceClasses>

/** Fills for the open floors, by the room ids their drawings use. */
export type RoomTint = ReadonlyMap<Storey, ReadonlyMap<string, string>>
export function roomTint(rows: readonly RoomStat[], classes: DistanceClasses): RoomTint {
  const floors = new Map<Storey, Map<string, string>>()
  for (const { room, metres } of rows) {
    let floor = floors.get(room.storey)
    if (!floor) floors.set(room.storey, (floor = new Map()))
    floor.set(room.number ?? room.key, metres === undefined ? classes.missed : classes.colour(metres))
  }
  return floors
}

/** The walk as the map already draws an indoor trip, with no steps to follow. */
export function walkFloors({ line }: Pick<StatWalk, 'line'>, map?: StepMap): JourneyFloors {
  const floors: JourneyFloors = { stretches: line, thresholds: [], steps: [], start: line[0], end: line.at(-1) }
  return intoCars(map ? tautFloors(floors, map).draw(floors) : floors)
}

/** The room closest in a straight line on the same floor. It names a point in a corridor. */
export function closestRoom(rooms: readonly StatPlace[], storey: Storey, [x, z]: XY): StatPlace | undefined {
  let best: StatPlace | undefined
  let nearest = Infinity
  for (const room of rooms) {
    if (room.storey !== storey) continue
    const away = Math.hypot(room.at[0] - x, room.at[1] - z)
    if (away >= nearest) continue
    nearest = away
    best = room
  }
  return best
}

/**
 * The place on a floor under a point of the screen, in the floor's own metres. The map's own
 * `unproject` meets the ground, metres above or below the floor, so it is only the first guess.
 */
export function pointOnFloor(
  frame: Frame,
  height: number,
  project: (at: readonly number[]) => readonly [number, number] | null,
  screen: { x: number; y: number },
  guess: XY,
): XY | undefined {
  const [ox, oy] = frame.put(0, 0, 0)
  const [ax, ay] = frame.put(1, 0, 0)
  const [bx, by] = frame.put(0, 1, 0)
  const [gx, gy] = frame.locate(guess, 0)
  const solve = (a: number, b: number, c: number, d: number, e: number, f: number): XY | undefined => {
    const det = a * d - b * c
    return det ? [(d * e - b * f) / det, (a * f - c * e) / det] : undefined
  }
  let at = solve(ax - ox, bx - ox, ay - oy, by - oy, gx - ox, gy - oy)
  for (let i = 0; at && i < 12; i++) {
    const [x, z]: XY = at
    const on = (u: number, v: number) => project(frame.put(u, v, height))
    const here = on(x, z)
    const right = on(x + 0.5, z)
    const down = on(x, z + 0.5)
    if (!here || !right || !down) return undefined
    const dx = screen.x - here[0]
    const dy = screen.y - here[1]
    if (Math.hypot(dx, dy) < 0.05) return at
    const move = solve(right[0] - here[0], down[0] - here[0], right[1] - here[1], down[1] - here[1], dx, dy)
    at = move && [x + move[0] / 2, z + move[1] / 2]
  }
  return undefined
}
