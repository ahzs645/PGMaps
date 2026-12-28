/**
 * The levels of the Northern Sport Centre and the Forestry Laboratory for `indoorFloor.ts`. Their drawings are plans with
 * walls, floors and steps, in the colours of the main buildings' floors. No DOM, no map.
 */
import ground from '../campus-ground.json'
import { facilityUses } from '../facilityPalette'
import { fromHall, hallFaces } from '../hallFrames'
import { halls } from '../indoorMaterials'
import type { DrawingFloor } from '../interiorDrawing'
import { facilityFloorScene, venueOf, type Storey } from '../mapFloors'
import type { FacilityLevel } from '../facilityRoutes'
import type { Collector, Spot } from './indoorFaces'
import { isGlass, openWalls, type Face } from './indoorShell'
import { threes, wallsOf } from './planShapes'
import { slabOf, zeroOf } from './storeys'
import { frameOf } from './venueFrames'

export const isLevel = (storey: Storey): storey is FacilityLevel => venueOf(storey) !== 'main'
/** From one floor of theirs to the next, and the ceiling under it. */
export const STOREY = 4

/** What has a ceiling of its own under a much higher roof. The halls, courts and the ways between them have not. */
const closedRooms = new Set(
  (['lab', 'office', 'other', 'washroom', 'change', 'clinic'] as const).map((use) =>
    parseInt(facilityUses[use][0].slice(1), 16),
  ),
)
export const isClosedRoom = (key: number) => closedRooms.has(key)

export const levelScene = (drawing: DrawingFloor, level: FacilityLevel) =>
  facilityFloorScene(level, drawing, frameOf(venueOf(level)), false)

/** The floor of a level. */
export const levelPlates = ({ regions }: DrawingFloor, level: FacilityLevel): Spot[][] =>
  regions.flatMap(({ positions }) => threes(positions, slabOf(level)))

/** Where the drawing cuts a landing that goes on under the one over it: its two ends and its height, as a nosing. */
const goesOn: Partial<Record<FacilityLevel, number[]>> = { '14-2': [-1.6, -2.4, 39.9, -1.7, -2.4, 41.5] }

/**
 * The map closes a stair well all round, so that nobody looks past it into nothing. Where a flight starts on the level
 * below or on a landing, that is a wall across its foot. Tells whether a face is one of those.
 */
export function acrossFoot({ treads }: DrawingFloor, level: FacilityLevel) {
  const feet = [goesOn[level] ?? []].filter(({ length }) => length)
  // A nosing is drawn 5 mm over its tread.
  for (let i = 0; i < treads.length; i += 6) if (treads[i + 1] < 0) feet.push(treads.slice(i, i + 6))
  const by = slabOf(level) - 0.005
  return (face: readonly Spot[]) =>
    feet.some(
      ([x, y, z, u, , w]) =>
        Math.abs(Math.min(...face.map((p) => p[1])) - y - by) < 0.01 &&
        face.every((p) => Math.min(Math.hypot(p[0] - x, p[2] - z), Math.hypot(p[0] - u, p[2] - w)) < 0.01),
    )
}

const upright = (a: Spot, b: Spot, low: number, high: number, material: string): Face => {
  const run = Math.hypot(b[0] - a[0], b[2] - a[2])
  let [tx, tz] = [(b[0] - a[0]) / run, (b[2] - a[2]) / run]
  if (tx < 0 || (tx === 0 && tz < 0)) [tx, tz] = [-tx, -tz]
  const along = [a, b].map(([x, , z]) => x * tx + z * tz)
  return {
    shape: [
      [a[0], low, a[2]],
      [b[0], low, b[2]],
      [b[0], high, b[2]],
      [a[0], high, a[2]],
    ],
    material,
    way: [tx, tz],
    off: a[2] * tx - a[0] * tz,
    from: Math.min(...along),
    to: Math.max(...along),
    low,
    high,
    drop: 0,
  }
}

/** The glass that the halls of `indoor-halls.json` have in the walls of these buildings. */
const hallGlass = (level: FacilityLevel) =>
  halls.flatMap((hall) => {
    const [own, shift] = Object.entries(hall.floors).find(([name]) => name.slice(0, 2) === level.slice(0, 2)) ?? []
    if (!own || shift === undefined) return []
    const by = shift + ground.floor1 - zeroOf(level)
    return hallFaces(hall, own).flatMap(({ corners, material, normal }) => {
      if (!isGlass(material) || Math.abs(normal[2]) > 0.1) return []
      const [low, high] = [Math.min, Math.max].map((of) => of(...corners.map((c) => c[2])) + by)
      const places = corners.map(([t, u]) => fromHall(hall, t, u)).sort((a, b) => a[0] - b[0] || a[1] - b[1])
      const [from, to] = [places[0], places[places.length - 1]]
      return [upright([from[0], 0, from[1]], [to[0], 0, to[1]], low, high, material)]
    })
  })

/** How far behind the outside of a wall its inner side is, at most. */
const THICK = 0.7
interface LevelWalls {
  /** Two ends of each side with the height of its foot. */
  sides: readonly (readonly [Spot, Spot, number])[]
  tops: readonly (readonly Spot[])[]
  level: FacilityLevel
  top: (x: number, z: number) => number
  shell: readonly Face[]
  outdoors: (x: number, z: number) => boolean
}
/** The walls of a level, with the windows of the closed building and of the halls open in them. */
export function addLevelWalls(faces: Collector, { sides, tops, level, top, shell, outdoors }: LevelWalls) {
  const known = new Set<string>()
  const { inWall } = wallsOf(tops)
  const walls = sides.flatMap(([a, b, low]) => {
    const run = Math.hypot(b[0] - a[0], b[2] - a[2])
    const key = [a, b].map((p) => Math.round(p[0] * 100) + ' ' + Math.round(p[2] * 100))
    const id = key.sort().join()
    if (known.has(id) || run < 0.02) return []
    known.add(id)
    const [x, z, u, w] = [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2, (b[2] - a[2]) / run, (a[0] - b[0]) / run]
    // The drawing's pieces of a wall lie over each other. Only what is on its outside shows.
    const ways = [1, -1].filter((by) => !inWall(x + u * by * 0.02, z + w * by * 0.02))
    if (
      !ways.length ||
      (ways.length === 1 && [0.25, 0.5].every((by) => outdoors(x + u * ways[0] * by, z + w * ways[0] * by)))
    )
      return []
    return [upright(a, b, low, top(x, z) + 0.02, 'plaster')]
  })
  const glass = [...shell, ...hallGlass(level)].filter(({ way, material }) => way && isGlass(material))
  const slab = slabOf(level)
  const open = openWalls([...walls, ...glass], slab + 0.1, slab + STOREY - 0.2, THICK)
  walls.forEach((_, i) => {
    for (const shape of open[i]) if (shape.length > 2) faces.put('walls', shape, 'plaster')
  })
  // They stand free under a high roof.
  for (const shape of tops) {
    const [x, z] = [0, 2].map((k) => (shape[0][k] + shape[1][k] + shape[2][k]) / 3)
    const y = top(x, z) + 0.02
    faces.put(
      'walls',
      shape.map((p): Spot => [p[0], y, p[2]]),
      'plaster',
    )
  }
}
