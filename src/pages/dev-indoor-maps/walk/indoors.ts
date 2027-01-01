/**
 * One floor of a building for someone who stands on it: `indoorParts`. The same drawings as the map's open floors, but with their cut walls carried up to the slab over them, a ceiling, and the closed buildings' windows.
 * Heights are those of the floor's drawing (`storeys.ts`). No DOM and no map.
 */
import type { ClosedFaces } from '../closedBuildings'
import type { FoldingGate } from '@/lib/foldingGate/foldingGate'
import { fromHall, gatesOf, hallFaces, type Hall } from '../hallFrames'
import { halls } from './halls'
import type { WallDoor } from '../exteriorDoors'
import { venueOf, type Storey } from '../mapFloors'
import { doorways } from './doorways'
import { collector, outline, type Collector, type Spot } from './indoorFaces'
import { addFloor, around, coveredBy, openIn, plates, walledBy, type Drawings } from './indoorFloor'
import { clearOfFlights, clearOfHalls, hallCeilings, hallRoofs, roofsOver, underRoofs } from './indoorRoofs'
import { addShell, isGlass, shellFaces, yardOf } from './indoorShell'
import type { Part } from './part'
import { gateParts } from './gates'
import { NO_SEAT, seatPart, seatParts } from './seats'
import type { RoomWindows } from './roomWindows'
import { clearOfLedge, clearOfRound, notRound, roundCeiling } from './roundRoom'
import { CELL, flightShift, heightGrid, SLAB, slabOf, storeysWith, zeroOf, type HeightGrid } from './storeys'
import { floors as mainFloors, wellsUnder } from './stairWells'
import { isLevel, STOREY } from './venueFloor'
import { campusSpot } from './venueFrames'

export { indoorWays, type IndoorWay } from './indoorWays'
export { outdoorsDrop } from './storeys'
export type { Drawings, FloorDrawing } from './indoorFloor'

export interface IndoorInput {
  floor: Storey
  /** The floors' drawings as the map loads them: this one, and those over it for ceilings and open halls. */
  drawings: Drawings
  /** `closedFaces` of `closedBuildings.ts` for the floor's building, in real materials. Without it the floor has no outside walls. */
  closed?: ClosedFaces
  /** The doors in the outside walls (`floorDoors`): the drawings' walls behind them get their openings. */
  doors?: readonly WallDoor[]
  dark?: boolean
  /** `room-windows.json`: the windows and openings between the rooms. */
  inner?: RoomWindows
}

/** How far round an open hall the floors over it are drawn, in cells of `heightGrid`. */
const ROUND = 14
/** A stair well is narrower than this on each side of its middle, and shows no more than itself. */
const NARROW = 4
/** What a room under a roof has over it where the roof is not known. */
const USUAL = 3
/** A roof hangs at least this high over the storey under it. */
const LOWEST = 1.5

/**
 * The parts: `floor`, `walls`, `ceiling`, `halls`, `glass`, the seats of a theatre (`seatParts`), folding gates (`gateParts`), and the closed buildings as `outside` and `outside-glass`.
 * Those two, with `yard` and `yard-glass` for what stands beside the rooms at its real height, are in place of the
 * outdoors' own `building-main`, which has no openings.
 */
export function indoorParts({ floor, drawings, closed, doors = [], dark = false, inner }: IndoorInput): Part[] {
  /** The other two buildings are small, and nearly all of theirs is open to a hall: their levels are drawn whole. */
  const small = isLevel(floor)
  const { faces, line } = doorways(collector(venueOf(floor), zeroOf(floor), dark), doors, floor)
  const flights = isLevel(floor) ? [] : flightsOf(drawings)
  const stack = storeysWith(floor).flatMap((name) => {
    const drawing = drawings[name]
    if (!drawing) return []
    /** How far a floor over or under this one is from where its own drawing has it. A flight goes from floor to floor. */
    const shift = (x: number, z: number, y?: number) => {
      // A flight goes as one, also where it stands across the line between two buildings.
      const own = y !== undefined && flights.find(({ low, high, cells }) => y > low && y < high && cells.has(x, z))
      const [u, w] = own ? own.at : [x, z]
      return flightShift(floor, name, u, w, y)
    }
    const slabs = heightGrid()
    const shapes = plates(drawing, name).map((shape) => {
      const [x, z] = [0, 2].map((k) => (shape[0][k] + shape[1][k] + shape[2][k]) / 3)
      const by = shift(x, z, shape[0][1])
      const moved = by ? shape.map(([x, y, z]): Spot => [x, y + by, z]) : shape
      slabs.add(moved, 'high')
      return moved
    })
    // The basement is hardly as high as a room.
    return [{ name, drawing, shift, slabs, shapes, thick: name === 'B' ? 0.1 : SLAB }]
  })
  const start = stack.findIndex(({ name }) => name === floor)
  if (start < 0) return []
  const own = hallRoofs(floor)
  const inRoof = underRoofs(own)
  const round = floor === '1' ? roundCeiling() : []
  const rooms = heightGrid()
  for (const { slabs } of stack) slabs.each(rooms.set)
  const { shell: beside, yard } = yardOf(closed ? shellFaces(closed, floor) : [], rooms)
  // The lower steps of the round stairs go through the wall of the rooms, with no floor under some of them.
  for (const { shape, material } of round.length ? clearOfRound(yard) : yard)
    faces.put(isGlass(material) ? 'yard-glass' : 'yard', shape, material || 'plaster')
  const cleared = clearOfFlights(clearOfHalls(beside, own, floor), stack[start].slabs)
  const outside = round.length ? clearOfRound(cleared) : cleared
  /** Their closed models have level plates under each storey, and over the greenhouse's glass roof. */
  const plate = ({ way, material, shape: [a, b, c], high, low }: (typeof outside)[number]) =>
    !way &&
    high - low < 0.05 &&
    (isGlass(material) ||
      // One that lies over a stair well has its middle where there is no floor.
      [a, b, c].some(([x, , z]) =>
        stack.some(({ slabs }) =>
          [0, 0.4, 0.8].some((by) => {
            const [u, w] = [(a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3]
            const slab = slabs.at(u + (x - u) * by, w + (z - w) * by)
            return slab > low - 0.1 && slab < low + 0.3
          }),
        ),
      ))
  const shell = small ? outside.filter((face) => !plate(face)) : outside
  const roofed = round.length ? notRound(shell) : shell
  const { roofs, uppers, ceilings } = roofsOver(roofed, stack[start].slabs, slabOf(floor) + LOWEST)
  const high = heightGrid()
  for (const shape of [...own.map((roof) => roof.shape), ...round])
    for (let k = 2; k < shape.length; k++) high.add([shape[0], shape[k - 1], shape[k]], 'high')
  high.each(roofs.set)
  for (const shape of [...ceilings, ...round]) faces.put('ceiling', shape, 'plaster', false)

  /** Where a wall of a storey ends: at the slab over it, or at the roof. */
  const topOf = (level: number) => {
    const { name, shift, thick } = stack[level]
    const over = stack[level + 1]
    const laid = hallCeilings(name)
    return (x: number, z: number) => {
      let best = -Infinity
      for (const [dx, dz] of around) best = Math.max(best, (over?.slabs.at(x + dx, z + dz) || -Infinity) - thick)
      if (best > -Infinity) return best
      for (const [dx, dz] of around) best = Math.max(best, roofs.at(x + dx, z + dz) || -Infinity)
      // By an open hall that is the edge of the storey's own slab, with the real roof over it.
      if (level === start && best < slabOf(name) + LOWEST)
        for (const [dx, dz] of around) best = Math.max(best, uppers.at(x + dx, z + dz) || -Infinity)
      if (best === -Infinity)
        best = (over ? slabOf(over.name) + over.shift(x, z) : slabOf(name) + shift(x, z) + USUAL) - thick
      // A plain ceiling never hangs under one that was measured.
      return Math.max(best, laid.at(x, z) + 0.03 || -Infinity)
    }
  }
  /** The walls that the other buildings' drawings have end a storey up where the roof is higher. */
  const wallTop = (level: number) => {
    const full = topOf(level)
    const most = slabOf(stack[level].name) + STOREY - SLAB
    return small ? (x: number, z: number) => Math.min(most, full(x, z)) : full
  }
  /** One storey, whole or what is in `mask`, with the slab over it. Returns the heights that one stands on. */
  const add = (level: number, mask?: HeightGrid) => {
    const { name, drawing, shift, slabs, thick } = stack[level]
    const over = stack[level + 1]
    const bare = (x: number, z: number) =>
      around.every(
        ([dx, dz]) =>
          !over?.slabs.has(x + dx, z + dz) &&
          !(small ? roofs.at(x + dx, z + dz) < slabOf(name) + STOREY + 1 : roofs.has(x + dx, z + dz)),
      )
    // Of a floor that is seen through a hall, what has any floor under it could be a stair well.
    const outdoors = (x: number, z: number) =>
      !!closed && (mask || small ? stack.every((storey) => !storey.slabs.has(x, z)) : !slabs.has(x, z))
    const seen = level > start ? 'below' : 'above'
    const top = wallTop(level)
    const under = addFloor(name === '1' ? withoutLedge(faces) : faces, {
      drawing,
      floor: name,
      dark,
      top,
      slabs,
      shift,
      bare,
      outdoors,
      shell,
      mask,
      seen,
      roofed: inRoof,
      inner,
    })
    if (!over) return under
    const shown = ([x, , z]: Spot) => !mask || mask.has(x, z)
    const lower = ([x, y, z]: Spot): Spot => [x, y - thick, z]
    for (const shape of over.shapes) if (shown(shape[0])) faces.put('ceiling', shape.map(lower), 'plaster', false)
    const walled = walledBy(over.name)
    // The upright edges of the slab where it stops at an open hall.
    for (const [a, b] of outline(over.shapes)) {
      const run = Math.hypot(b[0] - a[0], b[2] - a[2])
      if (run < 0.05 || !shown(a)) continue
      const [x, z, u, w] = [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2, (b[2] - a[2]) / run / 2, (b[0] - a[0]) / run / 2]
      if (walled(x, z)) continue
      if (!over.slabs.has(x - u, z + w) || !over.slabs.has(x + u, z - w))
        faces.put('walls', [lower(a), lower(b), b, a], 'plaster')
    }
    return under
  }
  /** The wide openings of some cells, and what is round them. */
  const wide = (cells: HeightGrid) => {
    if (!small) return cells.round(ROUND + NARROW, NARROW)
    const all = heightGrid()
    if (cells.size()) for (const { slabs } of stack) slabs.each(all.set)
    return all
  }

  const standing = add(start)
  /** A little under the floor, for what the drawing leaves out of it. */
  const patch = (x: number, z: number, height: number, by: number) => {
    const y = height - 0.03
    const corners: Spot[] = [
      [x - by, y, z - by],
      [x + by, y, z - by],
      [x + by, y, z + by],
      [x - by, y, z + by],
    ]
    faces.put('floor', corners, 'plate')
  }
  if (!small) {
    // The drawing leaves narrow gaps in the floor, along the edges of ramps and under some walls.
    const gaps = standing.gaps()
    // Between the rows of a theatre they would stand out over the lower one.
    const covered = coveredBy(floor)
    /** The opening for the stair down, which can have another one right under it and no floor. */
    const opened = openIn(floor)
    const well = (x: number, z: number) =>
      opened(x, z) || flights.some(({ upper, cells }) => upper === floor && cells.has(x, z))
    gaps.each((x, z, height) => !covered(x, z) && !well(x, z) && patch(x, z, height, 1.5 * CELL))
    // It stops short of many outside walls, and the ground outdoors would show there. Not into a stair well.
    const indoors = (x: number, z: number) => roofs.has(x, z) || !!stack[start + 1]?.slabs.has(x, z)
    const laid = hallFloors(floor)
    /** Out of a door the filler would lie on the ground, in plain sight through the glass. */
    const outOfDoor = (x: number, z: number) =>
      doors.some(({ storey, at, out }) => {
        const [dx, dz] = [x - at[0], z - at[1]]
        return storey === floor && dx * out[0] + dz * out[1] > -CELL && Math.hypot(dx, dz) < 2.5
      })
    standing.round(1).each((x, z) => {
      if (outOfDoor(x, z) || well(x, z)) return
      if (around.some(([dx, dz]) => laid.has(x + dx, z + dz))) return
      if (gaps.has(x, z) || !indoors(x, z) || stack.some(({ slabs }, level) => level <= start && slabs.has(x, z)))
        return
      const beside = around.map(([dx, dz]) => standing.at(x + dx, z + dz)).filter((height) => height > -Infinity)
      if (beside.length) patch(x, z, Math.min(...beside), CELL)
    })
  }
  // Storey by storey up, round what has a floor under it and none over it.
  const below = heightGrid()
  for (let level = start + 1; level < stack.length; level++) {
    const next = heightGrid()
    stack[level - 1].slabs.each((x, z, height) => {
      if (!stack[level].slabs.has(x, z) && !(roofs.at(x, z) < height + 6)) next.set(x, z, height)
    })
    // The Sport Centre's halls go up past two storeys.
    if (small) {
      below.each((x, z, height) => !stack[level].slabs.has(x, z) && next.set(x, z, height))
      next.each(below.set)
    }
    const open = wide(next)
    // The flight up from this floor shows in its well.
    if (level === start + 1) next.round(1).each(open.set)
    // Where one stands over the other, the well has no floor under it either.
    for (const { upper, cells } of flights) if (upper === stack[level].name) cells.each(open.set)
    if (!open.size()) break
    add(level, open)
  }
  // And down, where no floor up to this one hides it.
  const hidden = heightGrid()
  for (let level = start - 1; level >= 0; level--) {
    stack[level + 1].slabs.each(hidden.set)
    const next = heightGrid()
    const lids = roofsOver(shell, stack[level].slabs).roofs
    stack[level].slabs.each((x, z, height) => {
      if (!hidden.has(x, z) && !(lids.at(x, z) < slabOf(floor) + 2)) next.set(x, z, height)
    })
    const open = wide(next)
    // The flight down to this floor hides it, but not the walls that the flight stands between.
    for (const { upper, cells } of flights)
      if (upper === stack[level].name || upper === stack[level + 1].name) cells.each(open.set)
    if (open.size()) add(level, open)
  }
  if (closed) addShell(faces, shell, floor, standing, topOf(start))
  addHalls(faces, floor)
  addVestibules(faces, floor)
  line()
  const gates = gatesOn(floor)
  return faces
    .parts({ glass: 0.75, 'outside-glass': 0.75, 'yard-glass': 0.75, 'gate-glass': 0.8 }, [
      'doors',
      ...seatParts,
      ...gateParts,
    ])
    .map((part) => (gateParts.includes(part.id) ? { ...part, gates } : part))
}

/** Each stair: what it takes up of the plan, with a cell round it for its railing, between which heights, and its head. */
const flightsOf = (drawings: Drawings) =>
  mainFloors.flatMap((upper) =>
    wellsUnder(upper, drawings).map(({ foot, head, faces }) => {
      const cells = heightGrid()
      for (const face of faces) cells.add(face, 'low')
      return {
        upper,
        cells: cells.round(1),
        low: foot[1] - 0.05,
        high: head[1] - 0.05,
        at: [head[0], head[2]] as const,
      }
    }),
  )

/** Ways in whose vestibule no floor drawing has: the middle of the door, the way out of it, how deep and how wide. */
const vestibules = [
  { door: '04-260', floor: '2', at: [-16.452, -12.422], out: [0.97349, 0.22875], deep: 2.6, wide: 2.5, high: 2.6 },
] as const

/** The same list, which leaves the ledge by room 07-239 out of the floor. */
const withoutLedge = (faces: Collector): Collector => ({
  ...faces,
  put(part, corners, ...rest) {
    for (const shape of part === 'floor' ? clearOfLedge(corners) : [corners]) faces.put(part, shape, ...rest)
  },
})

/** A floor, two walls and a ceiling from the door to the hallway, where one would look down past the floor's edge. */
function addVestibules(faces: Collector, floor: Storey) {
  for (const { at, out, deep, wide, high } of vestibules.filter((one) => one.floor === floor)) {
    const low = slabOf(floor)
    const spot = (back: number, side: number, up: number): Spot => [
      at[0] - back * out[0] - side * out[1],
      low + up,
      at[1] - back * out[1] + side * out[0],
    ]
    const half = wide / 2
    const level = (up: number) => [spot(0, -half, up), spot(deep, -half, up), spot(deep, half, up), spot(0, half, up)]
    faces.put('floor', level(0.02), 'polished-floor')
    faces.put('ceiling', level(high), 'plaster', false)
    for (const side of [-half, half])
      faces.put(
        'walls',
        [spot(0, side, 0), spot(deep, side, 0), spot(deep, side, high), spot(0, side, high)],
        'plaster',
      )
    // Over the way in and, inside, between it and the hallway's walls.
    faces.put(
      'walls',
      [spot(0.17, -half, 2.27), spot(0.17, half, 2.27), spot(0.17, half, high), spot(0.17, -half, high)],
      'plaster',
    )
    for (const side of [-half, half]) {
      const jamb = Math.sign(side) * 0.97
      faces.put(
        'walls',
        [spot(0.17, side, 0), spot(0.17, jamb, 0), spot(0.17, jamb, 2.27), spot(0.17, side, 2.27)],
        'plaster',
      )
    }
  }
}

/** The tall halls as they are measured. What the map thins out to look past is solid here, but for the glass. */
function addHalls(faces: Collector, floor: Storey) {
  for (const { shape, material, up, grain, door, gate, seat, one } of hallShapes(floor)) {
    const clear = isGlass(material)
    const own = gate ? (clear ? 'gate-glass' : 'gate') : door ? 'doors' : clear ? 'glass' : 'halls'
    faces.put(seat ?? own, shape, material, up > -0.5, grain, one)
  }
}
/** Where they have floors, ramps and steps of their own. */
function hallFloors(floor: Storey) {
  const laid = heightGrid()
  for (const { shape, up, over, seat, gate } of hallShapes(floor))
    if (up > 0.5 && !over && !seat && !gate)
      for (let k = 2; k < shape.length; k++) laid.add([shape[0], shape[k - 1], shape[k]], 'high')
  return laid
}
/** The walls themselves have the paint here (`addFloor`). */
const unpainted = (hall: Hall): Hall => ({
  ...hall,
  parts: hall.parts.filter((part) => !(part.shape === 'face' && part.paint)),
})
/** A hall that shows from a floor, as which of its own floors, and how far up it goes for that. */
function* hallsFrom(floor: Storey) {
  for (const hall of halls) {
    // The Sport Centre's hall shows from all of its levels.
    // And a ceiling from the foot of the stair that goes up under it.
    const over = hall.under === floor
    const own = isLevel(floor)
      ? storeysWith(floor).find((level) => level in hall.floors)
      : over
        ? (Object.keys(hall.floors)[0] as Storey)
        : floor
    if (!own || hall.floors[own] === undefined) continue
    yield { hall, own, over, shift: hall.floors[own] - (isLevel(floor) ? zeroOf(floor) - zeroOf('1') : 0) }
  }
}
/** The folding gates on a floor, in the campus's metres. */
const gatesOn = (floor: Storey) =>
  [...hallsFrom(floor)].flatMap(({ hall, own, shift }) =>
    gatesOf(hall, own).map(
      (gate): FoldingGate => ({
        ...gate,
        track: gate.track.map(([t, u]) => campusSpot(venueOf(floor), fromHall(hall, t, u))),
        foot: gate.foot + shift + zeroOf(floor),
      }),
    ),
  )
function* hallShapes(floor: Storey) {
  for (const { hall, own, over, shift } of hallsFrom(floor)) {
    const seat = hall.seats && seatPart(hall.shows ?? [])
    for (const { corners, place, material, normal, door, gate, seat: one } of hallFaces(unpainted(hall), own)) {
      // Over the drawing's own floor.
      const lift = Math.abs(normal[2]) > 0.99 ? 0.012 : 0
      const shape = corners.map(([t, u, h]): Spot => {
        const [x, z] = fromHall(hall, t, u)
        return [x, h + shift + lift, z]
      })
      // A floor's joints go on into those of the floor round it.
      const grain = lift ? undefined : place
      // The rows are too close for the size of a person here, so one walks through them.
      yield { shape, material, up: normal[2], grain, over, door, gate, seat, one: seat && (one ?? NO_SEAT) }
    }
  }
}
