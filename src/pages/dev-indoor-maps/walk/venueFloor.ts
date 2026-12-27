/**
 * The levels of the Northern Sport Centre and the Forestry Laboratory for `indoorFloor.ts`. Their drawings are plans with
 * walls, floors and steps, in the colours of the main buildings' floors. No DOM, no map.
 */
import ground from '../campus-ground.json'
import { facilityUses } from '../facilityPalette'
import { fromHall, hallFaces } from '../hallFrames'
import { halls } from '../indoorMaterials'
import type { DrawingFloor } from '../interiorDrawing'
import type { Opening } from '../doorOpenings'
import { facilityFloorScene, venueOf, type Storey } from '../mapFloors'
import type { FacilityLevel } from '../facilityRoutes'
import { outline, type Collector, type Spot } from './indoorFaces'
import { isGlass, openWalls, type Face } from './indoorShell'
import { CELL, heightGrid, slabOf, zeroOf } from './storeys'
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
/** The ends of a door in these drawings stop short of its wall by up to this. */
const JAMB = 1.3
/** The doors that have a wall on both sides, from one to the other. */
export function levelOpenings({ doors, walls }: DrawingFloor): Opening[] {
  const { inWall } = wallsOf(topsOf(walls))
  const found: Opening[] = []
  for (let i = 0; i < doors.length; i += 18) {
    const [x, , z, u, , v] = doors.slice(i, i + 6)
    const run = Math.hypot(u - x, v - z)
    const [dx, dz] = [(u - x) / run, (v - z) / run]
    const end = (px: number, pz: number, way: number) => {
      for (let far = 0; far < JAMB; far += 0.05) {
        const at: [number, number] = [px + dx * way * far, pz + dz * way * far]
        if (inWall(...at)) return at
      }
    }
    const [from, to] = [end(x, z, -1), end(u, v, 1)]
    if (from && to) found.push([from, to])
  }
  return found
}

const threes = (list: readonly number[], up: number) =>
  Array.from({ length: list.length / 9 }, (_, i) =>
    [0, 3, 6].map((k): Spot => [list[9 * i + k], list[9 * i + k + 1] + up, list[9 * i + k + 2]]),
  )
/** The tops of the walls, which the drawings cut at one height. */
const topsOf = (walls: readonly number[]) => threes(walls, 0).filter((shape) => shape.every(([, y]) => y > CUT))
const CUT = 2.6
const inside = ([a, b, c]: readonly Spot[], x: number, z: number) => {
  const side = (p: Spot, q: Spot) => (q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0])
  const [r, s, t] = [side(a, b), side(b, c), side(c, a)]
  return (r > 0 && s > 0 && t > 0) || (r < 0 && s < 0 && t < 0)
}
/** Tells whether a place is in a wall. */
function wallsOf(tops: readonly (readonly Spot[])[]) {
  const squares = new Map<number, (readonly Spot[])[]>()
  const key = (i: number, j: number) => i * 10000 + j
  for (const shape of tops) {
    const [[west, east], [north, south]] = [0, 2].map((k) =>
      [Math.min, Math.max].map((of) => Math.floor(of(...shape.map((p) => p[k])))),
    )
    for (let i = west; i <= east; i++)
      for (let j = north; j <= south; j++) squares.set(key(i, j), [...(squares.get(key(i, j)) ?? []), shape])
  }
  const inWall = (x: number, z: number) =>
    !!squares.get(key(Math.floor(x), Math.floor(z)))?.some((shape) => inside(shape, x, z))
  return { inWall }
}

/** The largest gap in a floor that is taken for one of the drawing, square metres. Larger, it is open to the hall below. */
const GAP = 60

/** A floor's edge this near to a wall or to more floor ends at it. */
const REACH = 0.7
/** Strips from the edges of a floor to what it stops short of. */
function toWalls(plates: readonly Spot[][], tops: readonly (readonly Spot[])[]) {
  const { inWall } = wallsOf(tops)
  const { inWall: onFloor } = wallsOf(plates)
  return outline(plates).flatMap(([a, b]): Spot[][] => {
    const run = Math.hypot(b[0] - a[0], b[2] - a[2])
    const pieces = Math.ceil(run / 0.5)
    const [nx, nz] = [(b[2] - a[2]) / run, (a[0] - b[0]) / run]
    return Array.from({ length: pieces }).flatMap((_, k) => {
      const place = (t: number): Spot => [a[0] + (b[0] - a[0]) * t, a[1] - 0.005, a[2] + (b[2] - a[2]) * t]
      const [from, to, mid] = [place(k / pieces), place((k + 1) / pieces), place((k + 0.5) / pieces)]
      return [1, -1].flatMap((way) => {
        const on = (by: number) => [mid[0] + nx * way * by, mid[2] + nz * way * by] as const
        if (onFloor(...on(0.03))) return []
        for (let far = 0.03; far < REACH; far += 0.05) {
          if (!inWall(...on(far)) && !onFloor(...on(far))) continue
          const beyond = ([x, y, z]: Spot): Spot => [x + nx * way * (far + 0.05), y, z + nz * way * (far + 0.05)]
          return [[from, to, beyond(to), beyond(from)]]
        }
        return []
      })
    })
  })
}

/** The floor of a level, and squares over the gaps that its drawing leaves in it: under walls, and where rooms are not named. */
export const levelPlates = (drawing: DrawingFloor, level: FacilityLevel): Spot[][] => [
  ...floorOf(drawing, level),
  ...levelGaps(drawing, level),
]
const floorOf = ({ regions }: DrawingFloor, level: FacilityLevel) =>
  regions.flatMap(({ positions }) => threes(positions, slabOf(level)))
const gaps = new WeakMap<DrawingFloor, Spot[][]>()
/** Only what the drawing leaves out. */
export function levelGaps(drawing: DrawingFloor, level: FacilityLevel) {
  const found = gaps.get(drawing) ?? findGaps(drawing, level)
  gaps.set(drawing, found)
  return found
}
function findGaps(drawing: DrawingFloor, level: FacilityLevel): Spot[][] {
  const up = slabOf(level)
  const plates = floorOf(drawing, level)
  const tops = topsOf(drawing.walls)
  const extra = toWalls(plates, tops)
  /** A gap ends at floors and at walls. */
  const floor = heightGrid()
  for (const plate of [...plates, ...extra, ...tops]) floor.add(plate, 'high')
  const flights = heightGrid()
  for (const step of threes(drawing.stairs, 0)) if (Math.min(...step.map(([, y]) => y)) < -0.1) flights.add(step, 'low')
  const key = (i: number, j: number) => i * 10000 + j
  const [xs, zs] = [0, 2].map((k) => plates.flat().map((p) => Math.floor(p[k] / CELL)))
  const least = (list: number[]) => list.reduce((a, b) => Math.min(a, b)) - 1
  const most = (list: number[]) => list.reduce((a, b) => Math.max(a, b)) + 1
  const [west, east, north, south] = [least(xs), most(xs), least(zs), most(zs)]
  const seen = new Set<number>()
  for (let i = west; i <= east; i++)
    for (let j = north; j <= south; j++) {
      if (seen.has(key(i, j)) || floor.has((i + 0.5) * CELL, (j + 0.5) * CELL)) continue
      seen.add(key(i, j))
      const group = [[i, j]]
      let shut = true
      for (const [k, l] of group) {
        shut &&= k > west && k < east && l > north && l < south && !flights.has((k + 0.5) * CELL, (l + 0.5) * CELL)
        for (const [m, n] of [
          [k + 1, l],
          [k - 1, l],
          [k, l + 1],
          [k, l - 1],
        ]) {
          if (m < west || m > east || n < north || n > south || seen.has(key(m, n))) continue
          if (floor.has((m + 0.5) * CELL, (n + 0.5) * CELL)) continue
          seen.add(key(m, n))
          group.push([m, n])
        }
      }
      if (!shut || group.length * CELL * CELL > GAP) continue
      for (const [k, l] of group) {
        // The cells round it have some floor, not all.
        const [x0, x1, z0, z1, y] = [(k - 1) * CELL, (k + 2) * CELL, (l - 1) * CELL, (l + 2) * CELL, up - 0.01]
        extra.push([
          [x0, y, z0],
          [x1, y, z0],
          [x1, y, z1],
          [x0, y, z1],
        ])
      }
    }
  return extra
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
