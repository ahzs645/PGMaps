/** One floor's drawing for `indoors.ts`: what it stands on, and its cut walls carried up to the ceiling. No DOM, no map. */
import type { IndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { pointInRing } from '@/lib/geo/pointInRing'
import type { Campus } from '../campus'
import { mainOpenings, panelOpenings } from '../doorOpenings'
import { awayFrom, toHall, within } from '../hallFrames'
import { planOf } from '../hallMesh'
import { dressFloor } from '../indoorMaterials'
import { palette } from '../indoorPalette'
import type { DrawingFloor } from '../interiorDrawing'
import { mainFloorScene, venueOf, type Storey } from '../mapFloors'
import { drawingColours } from '../presentation'
import type { FloorDetails } from '../roomAreas'
import type { Point } from '../shellSurfaces'
import { halls } from './halls'
import { HEAD, addLeaf, doorIn, doorway } from './doorLeaves'
import { type Collector, type Edge, neighbours, outline, SLIP, type Spot, welded } from './indoorFaces'
import { addLiftFront, liftFronts } from './liftFronts'
import { addLockers } from './lockerBanks'
import { apart, byPlace, isGlass, parallel, windowsOf, without, type Face, type Window } from './indoorShell'
import {
  addWindow,
  goesPast,
  holeOf,
  lidOver,
  outerEdges,
  sideOfTable,
  windowsOn,
  type RoomWindows,
} from './roomWindows'
import { heightGrid, slabOf, zeroOf, type HeightGrid } from './storeys'
import { acrossFoot, addLevelWalls, isClosedRoom, isLevel, levelPlates, levelScene } from './venueFloor'
import { frameOf } from './venueFrames'

type MainDrawing = IndoorDrawing & { details?: FloorDetails }
/** A floor of the main buildings, or a level of the Northern Sport Centre or the Forestry Laboratory. */
export type FloorDrawing = MainDrawing | DrawingFloor
/** Each floor's drawing by its name, as far as they are here. */
export type Drawings = Partial<Record<Storey, FloorDrawing>>
type Point2 = readonly [number, number]
type Heights = (x: number, z: number) => number
/** The same for a wall that stands at `foot`. */
type Tops = (x: number, z: number, foot: number) => number

/** The drawing's own colours for a cut wall, its top, a cut pane, its top, a door to the outside and a slab. */
const [WALL, WALL_TOP, PANE, PANE_TOP, DOOR, PLATE] = [0xa3a3a0, 0xdeded9, 0x8bbac7, 0x557e8c, 0x83b9eb, 0xf7f7f5]
/** The threshold of a door in the other two buildings. */
const SILL = 0x9ecbf1
const LOCKERS = [drawingColours.lockers, drawingColours.lockerSide].map((hex) => parseInt(hex.slice(1), 16))
/** How high the drawing cuts its walls. */
const CUT = 0.605
const isCut = (rise: number) => Math.abs(rise - CUT) < 0.055
const COUNTERS = [drawingColours.counter, drawingColours.counterSide].map((hex) => parseInt(hex.slice(1), 16))
const COUNTER_REST = 0.45
/** The widest opening that is taken to have the head of a door. */
const WIDEST = 2.6
/** The galleries that stand inside a storey, and how far at least they are over the walls and door heads under them. */
const galleries = halls.flatMap((hall) => (hall.gallery ? [{ hall, ...hall.gallery }] : []))
const UNDER_GALLERY = 0.5
/** How thick the ceiling of a room in a taller hall is. */
const LID = 0.15
/** How thick a table top is that stands out over its base. */
const TABLE_TOP = 0.04
/** How far under the steps of a theatre the walls of the rooms there end, and what is looked at to know that they do. */
const UNDER_SEATS = 0.25
const beside = [
  [0.35, 0],
  [-0.35, 0],
  [0, 0.35],
  [0, -0.35],
]
/** The sides that the map gives an opening in a floor, down to the floor below. */
const WELL = 0x819ba9
/** What flights of stairs are made of, and their railings, with how high the hand is over a step. */
const STAIR = /-tread$|-riser$|^stair-|-rail$|^maroon-steel$/
const RAIL = /-rail$|^maroon-steel$/
const RAILING = 1.1
/** The top of a step and its front, by either. The map gives every second step of a flight the other's colour. */
const steps = new Map(
  [
    ['stair-tread', 'stair-riser'],
    ['stair-carpet', 'stair-carpet-riser'],
    ['rubber-tread', 'rubber-riser'],
    ['carpet-tread', 'timber-riser'],
  ].flatMap((pair) => pair.map((name) => [name, pair] as const)),
)
/** A place and the four next to it, as half of a wall's thickness is off its floor. */
export const around = [
  [0, 0],
  [0.4, 0],
  [-0.4, 0],
  [0, 0.4],
  [0, -0.4],
] as const

/** The floors of rooms, and the steps of a lecture theatre, which keep the drawing's colour. */
const isRoom = (name: string, key: number) => /^(carpet|vinyl|sealed|ceramic)/.test(name) || (!name && key >> 16 > 0xf0)

/** How far inside the glass of an outside window a drawing has the wall that the window is in, at most. */
const INSIDE = 0.45
/** The side of a post that a drawing has within a window: how deep at most, and how far off the glass. */
const [MULLION, ASIDE] = [0.35, 0.25]
/** How close to its own line a painted wall stands. */
const PAINT = 0.06

const names = ['', ...Object.keys(palette)]
const nobody: Campus['directory'] = { count: 0, get: () => undefined, search: () => [], pick: () => undefined }

/** Most plates have a thin top of their own, 2 cm up. The plate under it has no holes. Either can be half a cm off. */
function isTop(height: number) {
  const over = ((height * 10 + 1000) % 1) / 10
  return over > 0.01 && over < 0.05
}
const known = new WeakMap<FloorDrawing, Spot[][]>()
/** The base plates of a drawing, in metres over Floor 1. Together they are all that has a slab. */
export function plates(drawing: FloorDrawing, floor: Storey) {
  const find = () =>
    'regions' in drawing ? (isLevel(floor) ? levelPlates(drawing, floor) : []) : findPlates(drawing, floor)
  const shapes = known.get(drawing) ?? find()
  known.set(drawing, shapes)
  return shapes
}
function findPlates({ positions, colors, indices, details }: MainDrawing, floor: Storey) {
  const found: Spot[][] = []
  const gone = new Set(details?.overhead)
  const take = (p: Float32Array, c: Uint8Array, at: Uint32Array, base: number, from: number, all: boolean) => {
    for (let i = from; i < at.length; i += 3) {
      const v = 3 * at[i]
      if (((c[v] << 16) | (c[v + 1] << 8) | c[v + 2]) !== PLATE || (!all && gone.has(i))) continue
      const shape = [0, 1, 2].map((k): Spot => {
        const q = 3 * at[i + k]
        return [p[q], p[q + 1] + base, p[q + 2]]
      })
      const height = shape[0][1]
      if (shape[1][1] === height && shape[2][1] === height && !isTop(height)) found.push(shape)
    }
  }
  take(positions, colors, indices, floor === '1' ? -1 : slabOf(floor), 0, false)
  const mesh = details?.mesh
  if (mesh) take(mesh.positions, mesh.colors, mesh.indices, 0, details.depth ?? 0, true)
  return found
}

/** Where a hall has all the walls of a floor itself. */
export function walledBy(floor: Storey) {
  const own = halls.filter(({ ownWalls }) => ownWalls?.floors.includes(floor))
  return (x: number, z: number) => own.some((hall) => pointInRing(...toHall(hall, x, z), hall.ownWalls!.outline))
}

/** Where a stair is open to a floor over it that has no part of the stair itself. */
export function openIn(floor: Storey) {
  const own = halls.filter(({ open }) => open?.floors.includes(floor))
  return (x: number, z: number) => own.some((hall) => pointInRing(...toHall(hall, x, z), hall.open!.outline))
}

/** Within a hall that says what it covers. */
export function coveredBy(floor: Storey) {
  const own = halls.filter(({ outline, floors }) => outline && floor in floors)
  return (x: number, z: number) => own.some((hall) => pointInRing(...toHall(hall, x, z), hall.outline!))
}

export interface FloorInput {
  drawing: FloorDrawing
  floor: Storey
  dark: boolean
  /** Where a wall ends, and the slabs of this floor. */
  top: Heights
  slabs: HeightGrid
  /** How far this floor is from where its own drawing has it, and what is at a height between it and the next one. */
  shift: (x: number, z: number, y?: number) => number
  /** Whether a place has neither a slab nor a roof over it. */
  bare: (x: number, z: number) => boolean
  /** Whether a place is outside, where the closed buildings have the better face of a wall. */
  outdoors: (x: number, z: number) => boolean
  /** The closed buildings, for the windows in walls that are drawn without. */
  shell: readonly Face[]
  /** Only what is in this, for a floor that is seen through an open hall, and from where. */
  mask?: HeightGrid
  seen: 'above' | 'below'
  /** Whether a place is right under the roof that a hall has of its own (`underRoofs`). */
  roofed: (at: Point) => boolean
  /** The windows and openings between its rooms. */
  inner?: RoomWindows
}
/** A drawing in its real materials, with its corners in metres over Floor 1. Kept, as every floor looks into others. */
const ready = new WeakMap<FloorDrawing, Map<string, ReturnType<typeof prepare>>>()
function prepare(drawing: FloorDrawing, floor: Storey, dark: boolean) {
  const frame = frameOf(venueOf(floor))
  const own = 'regions' in drawing
  const scene = () => {
    if ('regions' in drawing && isLevel(floor)) return levelScene(drawing, floor)
    if (!('regions' in drawing) && !isLevel(floor))
      return mainFloorScene(floor, drawing, nobody, frame, false, { showRooms: true, framePassages: false })
    throw Error('This is the drawing of another building: ' + floor)
  }
  const plain = scene()
  const { positions, colours, indices, depth = 0, plain: flat, common, look } = dressFloor(plain, dark)
  const inPlan = planOf(frame)
  const at = new Float32Array(positions.length)
  for (let i = 0; i < at.length; i += 3) {
    const [x, z] = inPlan(positions[i], positions[i + 1])
    at[i] = x
    at[i + 1] = positions[i + 2] / frame.metre - zeroOf(floor)
    at[i + 2] = z
  }
  return {
    at,
    drawn: plain.colours,
    colours,
    kinds: look!.kinds,
    indices,
    depth,
    flat,
    common,
    openings: own ? panelOpenings(drawing.doors) : mainOpenings(drawing),
  }
}
function prepared(drawing: FloorDrawing, floor: Storey, dark: boolean) {
  const scenes = ready.get(drawing) ?? new Map<string, ReturnType<typeof prepare>>()
  ready.set(drawing, scenes)
  const key = floor + dark
  const scene = scenes.get(key) ?? prepare(drawing, floor, dark)
  scenes.set(key, scene)
  return scene
}

/** Each face of a drawing that can be stood on or run into, by its three corners, and whether it is a stair's tread. */
export function eachFace(
  drawing: FloorDrawing,
  floor: Storey,
  visit: (a: Spot, b: Spot, c: Spot, tread: boolean) => void,
) {
  const { at, drawn, kinds, indices, depth, flat, common } = prepared(drawing, floor, false)
  const spot = (v: number): Spot => [at[3 * v], at[3 * v + 1], at[3 * v + 2]]
  for (let i = depth; i < indices.length; i += 3) {
    if (i === common) i = flat
    if (i >= indices.length) break
    const v = indices[i]
    const key = (drawn[3 * v] << 16) | (drawn[3 * v + 1] << 8) | drawn[3 * v + 2]
    if (key !== DOOR) visit(spot(v), spot(indices[i + 1]), spot(indices[i + 2]), names[kinds[v]].endsWith('-tread'))
  }
}

/** Adds the floor. Returns the heights that one stands on. */
export function addFloor(
  faces: Collector,
  { drawing, floor, dark, top, slabs, shift, bare, outdoors, shell, mask, seen, roofed, inner }: FloorInput,
) {
  const { at, drawn, colours, kinds, indices, depth, flat, common, openings } = prepared(drawing, floor, dark)
  const spot = (v: number, lift = 0): Spot => [at[3 * v], at[3 * v + 1] + lift, at[3 * v + 2]]
  const own = isLevel(floor)
  const blocks = isLevel(floor) && 'treads' in drawing ? acrossFoot(drawing, floor) : undefined
  const under = heightGrid()
  /** The steps of a lecture theatre, with rooms under them. */
  const seats = heightGrid()
  const walled = walledBy(floor)
  const covered = coveredBy(floor)
  const walls: Spot[][] = []
  const panes: [Spot, Spot, number][] = []
  const sides: [Spot, Spot, number][] = []
  for (let i = depth; i < indices.length; i += 3) {
    // The theatres' steps, not the flat floor that the map can show instead.
    if (i === common) i = flat
    if (i >= indices.length) break
    const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]]
    const [x, z] = [at[3 * a], at[3 * a + 2]]
    if (mask && !mask.has(x, z)) continue
    const k = 3 * a
    const key = (drawn[k] << 16) | (drawn[k + 1] << 8) | drawn[k + 2]
    if (key === PANE_TOP || key === DOOR) continue
    // A mark on the plan for a door. The floor goes on under it.
    if (own && key === SILL) continue
    const [ya, yb, yc] = [at[k + 1], at[3 * b + 1], at[3 * c + 1]]
    const [low, high] = [Math.min(ya, yb, yc), Math.max(ya, yb, yc)]
    const by = shift(x, z)
    const level = high - low < 0.01
    // The flights, and the landings under this floor.
    const between = STAIR.test(names[kinds[a]]) || high < slabOf(floor) - 0.3
    if (!level && low < slabOf(floor) && blocks?.([spot(a), spot(b), spot(c)])) continue
    // From below they stand across the open hall, and the floor there has the walls that are real.
    if (key === WELL && seen === 'below' && high > slabOf(floor) - 0.3 && low < slabOf(floor) - 2) continue
    if (key === WALL_TOP) {
      // The undersides of the walls have the same colour, the other way round.
      const [ux, uz, vx, vz] = [at[3 * b] - x, at[3 * b + 2] - z, at[3 * c] - x, at[3 * c + 2] - z]
      if (own) walls.push([spot(a), spot(b), spot(c)])
      else if (level && ux * vz - vx * uz < 0) {
        const lift = (high - CUT < slabOf(floor) - 0.3 ? shift(x, z, high - CUT) : by) - CUT
        walls.push([spot(a, lift), spot(b, lift), spot(c, lift)])
      }
      continue
    }
    if (isCut(high - low) && (key === WALL || key === PANE)) {
      // Each side of a pane is two triangles. The one with the whole upper edge stands for both.
      const upper = [a, b, c].filter((v) => at[3 * v + 1] > low + 0.3)
      if ((own || key === PANE) && upper.length === 2)
        (own ? sides : panes).push([spot(upper[0]), spot(upper[1]), low + by])
      continue
    }
    if (level && !mask && low > slabOf(floor) - 2) {
      const lift = between ? shift(x, z, low) : 0
      under.add([spot(a, lift), spot(b, lift), spot(c, lift)], 'low')
    }
    if (level && flat !== undefined && i >= flat && low > slabOf(floor) + 1)
      seats.add([spot(a, by), spot(b, by), spot(c, by)], 'low')
    // Of a floor that is seen from below, only the slab's underside shows.
    if (level && !between && seen === 'below' && high + by < slabs.at(x, z) + 0.7) continue
    // Nearly everywhere the plate is under its own thin top.
    const [cx, cz] = [(x + at[3 * b] + at[3 * c]) / 3, (z + at[3 * b + 2] + at[3 * c + 2]) / 3]
    if (level && seen === 'above' && key === PLATE && isTop(high) && Math.abs(slabs.at(cx, cz) - high - by) < 0.1)
      continue
    // They have doors here (`lockerBanks.ts`).
    if (LOCKERS.includes(key)) continue
    // The floors under it are drawn themselves.
    if (names[kinds[a]] === 'lower-floor' && low < slabOf(floor) - 2) continue
    // The sides of an opening between two floors, down to the lower one.
    if (high - low > 2 && walled(cx, cz)) continue
    if (mask && !level && roofed([cx, (ya + yb + yc) / 3, cz])) continue
    // The edges of the thin tops.
    if (!level && high - low < 0.035) continue
    const rest = COUNTERS.includes(key) ? COUNTER_REST : 0
    // A railing goes with the step that it stands on.
    const rail = between && RAIL.test(names[kinds[a]])
    const post =
      rail && high - low > 0.7 && Math.max(...[b, c].map((v) => Math.hypot(at[3 * v] - x, at[3 * v + 2] - z))) < 0.15
    const lifted = (v: number) => {
      const y = at[3 * v + 1]
      if (!between) return spot(v, by + (level || y > low + 0.3 ? rest : 0))
      return spot(v, shift(x, z, rail && !(post && y < low + 0.3) ? y - RAILING : y))
    }
    const step = steps.get(names[kinds[a]])
    const upward = level && (at[3 * b] - x) * (at[3 * c + 2] - z) < (at[3 * c] - x) * (at[3 * b + 2] - z)
    const material = step
      ? step[upward ? 0 : 1]
      : { row: kinds[a], rgb: [colours[k], colours[k + 1], colours[k + 2]] as const }
    faces.put(isGlass(names[kinds[a]]) ? 'glass' : 'floor', [lifted(a), lifted(b), lifted(c)], material)
    // A room is inside, whether or not the closed buildings have a roof for it.
    if (level && (own ? isClosedRoom(key) : !mask && isRoom(names[kinds[a]], key)) && bare(x, z)) {
      const ceiling = (v: number): Spot => [at[3 * v], top(at[3 * v], at[3 * v + 2]), at[3 * v + 2]]
      faces.put('ceiling', [ceiling(a), ceiling(b), ceiling(c)], 'plaster', false)
    }
  }

  /** A room in a taller hall has a ceiling of its own, and its walls end there. A large table has a top and sides. */
  const lids = (inner?.lids[floor] ?? []).filter(({ table, open }) => !table && !open)
  const openTops = (inner?.lids[floor] ?? []).filter(({ open }) => open)
  const tables = (inner?.lids[floor] ?? []).filter(({ table }) => table)
  const slabAt = (x: number, z: number) =>
    around.map(([dx, dz]) => slabs.at(x + dx, z + dz)).find((height) => !Number.isNaN(height)) ?? NaN
  for (const { height, triangles, table, base } of [...lids, ...tables]) {
    const foot = base ? height - TABLE_TOP : 0
    for (const [ax, az, bx, bz, cx, cz] of triangles) {
      const at = (slabAt((ax + bx + cx) / 3, (az + bz + cz) / 3) || slabOf(floor)) + height
      if (mask && !mask.has((ax + bx + cx) / 3, (az + bz + cz) / 3)) continue
      const corners: Spot[] = [
        [ax, at, az],
        [bx, at, bz],
        [cx, at, cz],
      ]
      if (!table) faces.put('ceiling', corners, 'plaster', false)
      const over = corners.map(([x, y, z]): Spot => [x, y + (table ? 0 : LID), z])
      faces.put('walls', over, table ?? 'plaster')
      if (!table) continue
      for (const [px, pz, qx, qz] of outerEdges([ax, az, bx, bz, cx, cz], triangles))
        faces.put(
          'walls',
          [
            [px, at - height + foot, pz],
            [qx, at - height + foot, qz],
            [qx, at, qz],
            [px, at, pz],
          ],
          table,
        )
    }
    if (!table || !base) continue
    const low = slabAt(base[0][0], base[0][1]) || slabOf(floor)
    for (const [k, [px, pz]] of base.entries()) {
      const [qx, qz] = base[(k + 1) % base.length]
      const side: Spot[] = [
        [px, low, pz],
        [qx, low, qz],
        [qx, low + foot, qz],
        [px, low + foot, pz],
      ]
      faces.put('walls', side, table)
    }
  }
  /** A wall under a gallery ends there, and one under a lecture theatre at its steps. */
  const end: Tops = (x, z, foot) => {
    const lid = lids.length ? lidOver(lids, x, z) : undefined
    if (lid) return Math.min(top(x, z), (slabAt(x, z) || slabOf(floor)) + lid.height + LID)
    // Inside it, not its own walls round the seats. A hall with an outline has those itself, so what reaches them ends too.
    const none = covered(x, z) ? Infinity : -Infinity
    const over = Math.min(...beside.map(([dx, dz]) => seats.at(x + dx, z + dz) || none))
    if (over > foot + 1 && over < Infinity) return Math.min(top(x, z), over - UNDER_SEATS)
    for (const { hall, areas, height } of galleries)
      if (foot < height - UNDER_GALLERY && areas.some((area) => within(area, toHall(hall, x, z)))) return height - 0.05
    const until = raised.find(({ hall, ends }) => ends && within(ends, toHall(hall, x, z)))
    return Math.min(top(x, z), until ? until.ends![4] + until.hall.floors[floor] + shift(x, z) : Infinity)
  }
  /**
   * Where the walls with nothing over them end, by the middle of one. Such a wall ends level: by each place along it, it
   * would slope where it meets one that goes on up.
   */
  const openTop = (x: number, z: number) => {
    const open = openTops.length ? lidOver(openTops, x, z) : undefined
    return open ? (slabAt(x, z) || slabOf(floor)) + open.height : Infinity
  }
  const raised = halls.flatMap((hall) =>
    hall.parts.flatMap((part) =>
      floor in hall.floors && part.shape === 'raise' && (!part.floors || part.floors.includes(floor))
        ? [{ hall, area: part.area, material: part.material, ends: part.ends }]
        : [],
    ),
  )
  /** Walls that the map colours as high as it draws them. Here they have their colour up to the ceiling. */
  const painted = halls.flatMap((hall) =>
    hall.parts.flatMap((part) =>
      floor in hall.floors && part.shape === 'face' && part.paint && (!part.floors || part.floors.includes(floor))
        ? part.faces.map((face) => ({ hall, line: face.slice(0, 2), material: part.material }))
        : [],
    ),
  )
  const between = inner && !own ? windowsOn(inner, floor, slabAt) : []
  const shown = between.filter(({ a, b }) => !mask || mask.has((a[0] + b[0]) / 2, (a[1] + b[1]) / 2))
  for (const one of shown) addWindow(faces, one)
  const windows = byPlace(own ? [] : [...windowsOf(shell, slabOf(floor) - 1, slabOf(floor) + 5), ...shown.map(holeOf)])
  const drawnWalls: DrawnWall[] = []
  const boards = skirtings(floor)
  if (own) addLevelWalls(faces, { sides, tops: walls, level: floor, top, shell, outdoors })
  const edges = own ? [] : welded(outline(walls))
  /** What a wall is of, by the middle of one side. */
  const materialAt = (x: number, z: number) =>
    raised.find(({ hall, area }) => within(area, toHall(hall, x, z), 0.05))?.material ??
    painted.find(({ hall, line }) => awayFrom(line, toHall(hall, x, z)) < PAINT)?.material ??
    'plaster'
  const nextTo = neighbours(edges)
  const endOf = wallEnds(nextTo, windows, materialAt)
  const stands = new Set(
    edges.filter((edge) => {
      const [a, b] = edge
      if (longOf(edge) < 0.001) return false
      const [x, z] = [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2]
      if (walled(x, z)) return false
      // Of a floor that is seen through a hall, no wall stands up in the room under that hall's roof.
      if (mask && roofed([x, a[1] + 1, z])) return false
      const [ox, oz] = outOf(edge)
      const off = [0.25, 0.5].map((by) => [x + ox * by, z + oz * by])
      if (off.every(([x, z]) => !under.has(x, z) && outdoors(x, z))) return false
      return !sideOfTable(tables, x, z, [ox, oz])
    }),
  )
  for (const edge of stands) {
    if (isLeftOver(edge, stands, nextTo)) continue
    const [a, b] = edge
    const [x, z] = [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2]
    const out = outOf(edge)
    // Between two levels, down to the lower one.
    let foot = a[1]
    for (const [dx, dz] of around) {
      const height = under.at(x + dx, z + dz)
      if (height < foot && height > a[1] - 1.6) foot = height
    }
    const material = materialAt(x, z)
    drawnWalls.push({ a, b, material })
    addSkirting(faces, boards, a, b, foot, out, windows)
    const openings = { windows, out }
    const open = openTop(x, z)
    if (open < Infinity) {
      addWall(faces, a, b, foot, (...at) => Math.min(end(...at), open), material, openings)
      continue
    }
    const half: Spot = [x, a[1], z]
    const halves = material === 'plaster' && longOf(edge) < THICK ? endOf(edge) : undefined
    if (halves) {
      addWall(faces, a, half, foot, end, halves[0], openings)
      addWall(faces, half, b, foot, end, halves[1], openings)
    } else addWall(faces, a, b, foot, end, material, openings)
  }
  for (const [a, b, low] of panes) addWall(faces, a, b, low, end, 'indoor-glass')

  if (!own) addLockers(faces, floor, slabAt)
  const lifts = liftFronts(floor)
  for (const opening of [...openings, ...lifts.map(({ line }) => line)]) {
    const door = doorIn(floor, opening)
    const [a, b] = door ? doorway(door, opening) : opening
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]]
    const run = Math.hypot(dx, dz)
    const [x, z] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    const slab = around.map(([dx, dz]) => slabs.at(x + dx, z + dz)).find((height) => !Number.isNaN(height))
    if (run > WIDEST || slab === undefined || (mask && !mask.has(x, z))) continue
    const lift = lifts.find(({ line }) => line === opening)
    if (lift) addLiftFront(faces, lift, slab)
    const over = [1, -1].map((s) => besideDoor(drawnWalls, a, b, s))
    if (door) addLeaf(faces, [a, b], door, slab, [over[0].off, over[1].off])
    const head = slab + HEAD
    if (top(x, z) < head + 0.05) continue
    const corner = (q: readonly [number, number], s: number): Spot => {
      const { off } = over[s > 0 ? 0 : 1]
      return [q[0] - (s * dz * off) / run, head, q[1] + (s * dx * off) / run]
    }
    // Over an outside door too there can be a window. Under the seats of a theatre it ends with the walls beside it.
    const open = openTop(x, z)
    const until: Tops = (x, z) => Math.min(end(x, z, slab), open)
    for (const s of [1, -1])
      addWall(faces, corner(a, s), corner(b, s), head, until, over[s > 0 ? 0 : 1].material, {
        windows,
        out: [(-s * dz) / run, (s * dx) / run],
      })
    // Glass from the floor to over the head of a door has no wall there that ends.
    if (!between.some((one) => goesPast(one, [x, z], head)))
      faces.put('walls', [corner(a, 1), corner(b, 1), corner(b, -1), corner(a, -1)], 'plaster', false)
  }
  return under
}

/** The floors of the halls that have a skirting board on this storey, each with its height and the board. */
const skirtings = (floor: Storey) =>
  halls.flatMap((hall) => {
    const { skirting, floors, parts } = hall
    if (!skirting || !(floor in floors)) return []
    return parts.flatMap((part) =>
      part.shape === 'face' && !part.paint && (!part.floors || part.floors.includes(floor))
        ? part.faces.flatMap((ring) => {
            const height = ring[0][2]
            return ring.every(([, , h]) => h === height)
              ? [
                  {
                    hall,
                    ring: ring.map(([t, u]): Point2 => [t, u]),
                    height: height + floors[floor],
                    material: skirting.material,
                    high: skirting.height,
                  },
                ]
              : []
          })
        : [],
    )
  })
/** How far a skirting board stands out of its wall, and the piece of a wall that has it or not. */
const [BOARD, BIT] = [0.014, 0.1]
/** The board at the foot of a wall, where that has the floor of such a hall in front of it and no opening. */
function addSkirting(
  faces: Collector,
  boards: ReturnType<typeof skirtings>,
  a: Spot,
  b: Spot,
  foot: number,
  [ox, oz]: Point2,
  windows: Openings['windows'],
) {
  if (!boards.length) return
  const run = Math.hypot(b[0] - a[0], b[2] - a[2])
  const [ux, uz] = [(b[0] - a[0]) / run, (b[2] - a[2]) / run]
  const count = Math.max(1, Math.round(run / BIT))
  const boardAt = (k: number) => {
    const s = ((k + 0.5) * run) / count
    const [x, z] = [a[0] + s * ux + 0.2 * ox, a[2] + s * uz + 0.2 * oz]
    const here = boards.filter(({ height }) => foot < height + 0.05 && foot > height - 0.3)
    return here.find(({ hall, ring }) => pointInRing(...toHall(hall, x, z), ring))
  }
  let holes: Hole[] | undefined
  for (let k = 0; k < count; ) {
    const board = boardAt(k)
    let end = k + 1
    while (end < count && boardAt(end)?.height === board?.height) end++
    const [from, to] = [(k * run) / count, (end * run) / count]
    k = end
    if (!board) continue
    const top = board.height + board.high
    holes ??= holesIn(a, b, run, foot, top, windows)
    let pieces = [[from, to]]
    for (const hole of holes)
      if (hole.high - hole.low > board.high / 2)
        pieces = pieces.flatMap(([p, q]) => [
          [p, Math.min(q, hole.from)],
          [Math.max(p, hole.to), q],
        ])
    const spot = (s: number, y: number, off: number): Spot => [a[0] + s * ux + off * ox, y, a[2] + s * uz + off * oz]
    for (const [p, q] of pieces) {
      if (q - p < 0.02) continue
      const front = [spot(p, foot, BOARD), spot(q, foot, BOARD), spot(q, top, BOARD), spot(p, top, BOARD)]
      faces.put('walls', front, board.material)
      faces.put('walls', [front[3], front[2], spot(q, top, 0), spot(p, top, 0)], board.material)
    }
  }
}

interface DrawnWall {
  a: Spot
  b: Spot
  material: string
}
/** The wall over a door where no drawn wall ends beside it. */
const NO_WALL = { off: 0.09, material: 'plaster' }
/** How far off the middle of a doorway the walls beside it stand on one side, and what they are of. */
function besideDoor(walls: readonly DrawnWall[], a: Point2, b: Point2, side: number) {
  const run = Math.hypot(b[0] - a[0], b[1] - a[1])
  const [ux, uz] = [(b[0] - a[0]) / run, (b[1] - a[1]) / run]
  const place = ([x, , z]: Spot) => [(x - a[0]) * ux + (z - a[1]) * uz, side * ((z - a[1]) * ux - (x - a[0]) * uz)]
  const near = walls.flatMap(({ a: p, b: q, material }) => {
    const [[s, d], [t, e]] = [place(p), place(q)]
    const [from, to] = [Math.min(s, t), Math.max(s, t)]
    const ends = Math.min(Math.abs(to), Math.abs(from - run)) < 0.15
    return ends &&
      to - from > 0.1 &&
      Math.abs(d - e) < 0.09 * (to - from) &&
      Math.min(d, e) > 0.03 &&
      Math.max(d, e) < 0.3
      ? [{ off: Math.abs(to) < 0.15 ? (s > t ? d : e) : s < t ? d : e, material }]
      : []
  })
  return near.sort((one, other) => other.off - one.off)[0] ?? NO_WALL
}

/** How thick a wall is at most, metres, and how close to the glass one ends. */
const [THICK, BY_GLASS] = [0.35, 0.2]
const longOf = ([a, b]: Edge) => Math.hypot(b[0] - a[0], b[2] - a[2])
/** The way out of a wall, as all of the tops go round the same way. */
const outOf = ([a, b]: Edge): Point2 => [(a[2] - b[2]) / longOf([a, b]), (b[0] - a[0]) / longOf([a, b])]
/** A step in a wall is at most this deep, metres. */
const STEP = 0.1
/**
 * A step between two walls that are not drawn, because the outside wall stands for them. Alone it is a thin strip from the
 * floor to the ceiling in front of that wall and its windows.
 */
function isLeftOver(edge: Edge, stands: ReadonlySet<Edge>, nextTo: ReturnType<typeof neighbours>) {
  let run = longOf(edge)
  for (const way of [0, 1] as const) {
    let next = nextTo(edge)[way]
    while (next && stands.has(next) && run < THICK) {
      run += longOf(next)
      next = nextTo(next)[way]
    }
    if (!next || stands.has(next)) return false
  }
  return run < THICK
}
/**
 * The colours of a wall's two sides, for the end of it beside a window. The end shows between the frame and the wall, where
 * it is a strip of the other room's colour unless each half has the colour of its own side.
 */
function wallEnds(
  nextTo: ReturnType<typeof neighbours>,
  windows: Openings['windows'],
  materialAt: (x: number, z: number) => string,
) {
  return ([a, b]: Edge): [string, string] | undefined => {
    const [before, after] = nextTo([a, b])
    if (!before || !after) return
    const [x, z] = [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2]
    const byGlass = [...windows([a, b])].some(({ way: [u, w], off, from, to }) =>
      [from, to].some((at) => Math.hypot(at * u - off * w - x, at * w + off * u - z) < BY_GLASS),
    )
    if (!byGlass) return
    const [one, other] = [before, after].map(([p, q]) => materialAt((p[0] + q[0]) / 2, (p[2] + q[2]) / 2))
    return one === 'plaster' && other === 'plaster' ? undefined : [one, other]
  }
}

interface Openings {
  windows: ReturnType<typeof byPlace<Window>>
  /** The way out of the wall on this side. */
  out: readonly [number, number]
}
/** One side of a wall, from `low` to the ceiling. In pieces where that is not level, and open where a window is. */
function addWall(faces: Collector, a: Spot, b: Spot, low: number, top: Tops, material: string, openings?: Openings) {
  const run = Math.hypot(b[0] - a[0], b[2] - a[2])
  const pieces = Math.max(1, Math.ceil(run / 1.2))
  const place = (k: number, y: number): Spot => [
    a[0] + ((b[0] - a[0]) * k) / pieces,
    y,
    a[2] + ((b[2] - a[2]) * k) / pieces,
  ]
  // A little into the slab, so that nothing shines through where they meet.
  const tops = Array.from({ length: pieces + 1 }, (_, k) => {
    const [x, , z] = place(k, 0)
    return Math.max(low, top(x, z, low)) + 0.02
  })
  const holes = openings ? holesIn(a, b, run, low, Math.max(...tops), openings.windows) : []
  const same = (k: number, from: number) => Math.abs(tops[k] - tops[from]) < 0.01
  for (let k = 0; k < pieces; ) {
    let end = k + 1
    while (end < pieces && same(end + 1, k) && same(end, k)) end++
    let shapes: Point[][] = [
      [place(k, low), place(end, low), place(end, tops[end]), place(k, tops[k])].map(([x, y, z]): Point => [x, y, z]),
    ]
    for (const { from, to, low: foot, high: head } of holes) {
      const along = ([x, , z]: Point) => ((x - a[0]) * (b[0] - a[0]) + (z - a[2]) * (b[2] - a[2])) / run
      const planes = [
        (p: Point) => along(p) - from,
        (p: Point) => to - along(p),
        (p: Point) => p[1] - foot,
        (p: Point) => head - p[1],
      ]
      shapes = shapes.flatMap((shape) => without(shape, planes))
    }
    for (const shape of shapes) if (shape.length > 2) faces.put(isGlass(material) ? 'glass' : 'walls', shape, material)
    k = end
  }
  if (openings) addReveals(faces, a, b, run, low, holes, material, openings.out)
}

/** A window as the wall from `a` to `b` has it: metres along that and heights, and how far off the wall its glass is. */
type Hole = Pick<Window, 'from' | 'to' | 'low' | 'high'> & { deep: number }
function holesIn(a: Spot, b: Spot, run: number, low: number, high: number, windows: Openings['windows']): Hole[] {
  const way = [(b[0] - a[0]) / run, (b[2] - a[2]) / run]
  const holes = [...windows([a, b])].flatMap((pane): Hole[] => {
    const deep = apart(pane, [a, b])
    const same = Math.sign(pane.way[0] * way[0] + pane.way[1] * way[1])
    // The window has posts of its own.
    if (pane.loose && run < MULLION && Math.abs(deep) < ASIDE && (run < 0.05 || !parallel(pane.way, way, 0.985))) {
      const at = ((a[0] + b[0]) * pane.way[0] + (a[2] + b[2]) * pane.way[1]) / 2
      const inside = at > pane.from + 0.04 && at < pane.to - 0.04
      // Its front has an underside over the glass like the wall beside it, and its flanks have none.
      const by = parallel(pane.way, way, 0.7) ? deep * same : 0
      return inside
        ? [{ from: 0, to: run, low: Math.max(low, pane.low), high: Math.min(high, pane.high), deep: by }]
        : []
    }
    // A step in a wall that an outside window goes past.
    if (!pane.loose && run < STEP && Math.abs(deep) < INSIDE && !parallel(pane.way, way, 0.7)) {
      const at = ((a[0] + b[0]) * pane.way[0] + (a[2] + b[2]) * pane.way[1]) / 2
      return at > pane.from + STEP && at < pane.to - STEP
        ? [{ from: 0, to: run, low: Math.max(low, pane.low), high: Math.min(high, pane.high), deep: 0 }]
        : []
    }
    // A short wall is turned a little where it was made to meet the next one (`welded`).
    const least = pane.loose ? 0.985 : Math.cos(0.032 + SLIP / run)
    if (run < 0.05 || Math.abs(deep) > INSIDE || !parallel(pane.way, way, least)) return []
    const start = a[0] * pane.way[0] + a[2] * pane.way[1]
    const ends = [pane.from, pane.to].map((at) => (at - start) * same)
    const [from, to] = [Math.max(0, Math.min(...ends)), Math.min(run, Math.max(...ends))]
    const [foot, head] = [Math.max(low, pane.low), Math.min(high, pane.high)]
    return to - from > 0.02 && head - foot > 0.02 ? [{ from, to, low: foot, high: head, deep: deep * same }] : []
  })
  return joined(joined(holes, 'from', 'to', 'low', 'high'), 'low', 'high', 'from', 'to')
}
/** Holes that lie edge to edge as one, so that a wall is cut into few pieces. */
function joined(holes: readonly Hole[], from: keyof Hole, to: keyof Hole, low: keyof Hole, high: keyof Hole) {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.03
  const next: Hole[] = []
  for (const hole of [...holes].sort((a, b) => a[from] - b[from])) {
    const before = next.find(
      (one) => near(one[low], hole[low]) && near(one[high], hole[high]) && hole[from] < one[to] + 0.03,
    )
    if (before) before[to] = Math.max(before[to], hole[to])
    else next.push({ ...hole })
  }
  return next
}
/** The sill, the head and the sides from a wall to the glass, on the side that looks into the room. */
function addReveals(
  faces: Collector,
  a: Spot,
  b: Spot,
  run: number,
  /** Where the wall begins. */
  foot: number,
  holes: readonly Hole[],
  material: string,
  out: readonly [number, number],
) {
  if (!holes.length) return
  const [u, w] = [(b[0] - a[0]) / run, (b[2] - a[2]) / run]
  const spot = (at: number, y: number, by: number): Spot => [a[0] + at * u - by * w, y, a[2] + at * w + by * u]
  const open = (at: number, y: number) =>
    holes.some(({ from, to, low, high }) => at > from && at < to && y > low && y < high)
  for (const { from, to, low, high, deep } of holes) {
    // The other side of the wall looks at the glass.
    if (deep * (out[1] * u - out[0] * w) > -0.02) continue
    const [middle, half] = [(from + to) / 2, (low + high) / 2]
    const edge = (p: readonly [number, number], q: readonly [number, number], up = true) =>
      faces.put('walls', [spot(...p, 0), spot(...q, 0), spot(...q, deep), spot(...p, deep)], material, up)
    // A window that goes on under the wall, as over the head of a door, has no sill there.
    if (low > foot + 0.005 && !open(middle, low - 0.02)) edge([from, low], [to, low])
    if (!open(middle, high + 0.02)) edge([from, high], [to, high], false)
    if (from > 0.02 && !open(from - 0.02, half)) edge([from, low], [from, high])
    if (to < run - 0.02 && !open(to + 0.02, half)) edge([to, low], [to, high])
  }
}
