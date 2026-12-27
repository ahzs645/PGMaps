/**
 * One floor of a building for someone who stands on it: `indoorParts`. The same drawings as the map's open floors, but with their cut walls carried up to the slab over them, a ceiling, and the closed buildings' windows.
 * Heights are those of the floor's drawing (`storeys.ts`). No DOM and no map.
 */
import type { ClosedFaces } from '../closedBuildings'
import { fromHall, hallFaces } from '../hallFrames'
import { halls } from '../indoorMaterials'
import { venueOf, type Storey } from '../mapFloors'
import { collector, outline, type Collector, type Spot } from './indoorFaces'
import { addFloor, around, plates, type Drawings } from './indoorFloor'
import { clearOfFlights, clearOfHalls, hallRoofs, roofsOver } from './indoorRoofs'
import { addShell, isGlass, shellFaces } from './indoorShell'
import type { Part } from './part'
import { clearOfRound, notRound, roundCeiling } from './roundRoom'
import { CELL, heightGrid, SLAB, slabOf, storeyDrop, storeysWith, zeroOf, type HeightGrid } from './storeys'
import { isLevel, STOREY } from './venueFloor'

export { indoorWays, type IndoorWay } from './indoorWays'
export { outdoorsDrop } from './storeys'
export type { Drawings, FloorDrawing } from './indoorFloor'

export interface IndoorInput {
  floor: Storey
  /** The floors' drawings as the map loads them: this one, and those over it for ceilings and open halls. */
  drawings: Drawings
  /** `closedFaces` of `closedBuildings.ts` for the floor's building, in real materials. Without it the floor has no outside walls. */
  closed?: ClosedFaces
  dark?: boolean
}

/** How far round an open hall the floors over it are drawn, in cells of `heightGrid`. */
const ROUND = 14
/** A stair well is narrower than this on each side of its middle, and shows no more than itself. */
const NARROW = 4
/** What a room under a roof has over it where the roof is not known. */
const USUAL = 3

/**
 * The parts: `floor`, `walls`, `ceiling`, `halls`, `glass`, and the closed buildings as `outside` and `outside-glass`.
 * The last two stand for the outdoors' own `building-main`, which has no openings.
 */
export function indoorParts({ floor, drawings, closed, dark = false }: IndoorInput): Part[] {
  /** The other two buildings are small, and nearly all of theirs is open to a hall: their levels are drawn whole. */
  const small = isLevel(floor)
  const faces = collector(venueOf(floor), zeroOf(floor), dark)
  const stack = storeysWith(floor).flatMap((name) => {
    const drawing = drawings[name]
    if (!drawing) return []
    /** How far a floor over or under this one is from where its own drawing has it. */
    const shift = (x: number, z: number) => (name === floor ? 0 : storeyDrop(name, x, z) - storeyDrop(floor, x, z))
    const slabs = heightGrid()
    const shapes = plates(drawing, name).map((shape) => {
      const [x, z] = [0, 2].map((k) => (shape[0][k] + shape[1][k] + shape[2][k]) / 3)
      const by = shift(x, z)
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
  const round = floor === '1' ? roundCeiling() : []
  const cleared = closed ? clearOfFlights(clearOfHalls(shellFaces(closed, floor), floor, own), stack[start].slabs) : []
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
  const { roofs, ceilings } = roofsOver(round.length ? notRound(shell) : shell, stack[start].slabs)
  const high = heightGrid()
  for (const shape of [...own.map((roof) => roof.shape), ...round])
    for (let k = 2; k < shape.length; k++) high.add([shape[0], shape[k - 1], shape[k]], 'high')
  high.each(roofs.set)
  for (const shape of [...ceilings, ...round]) faces.put('ceiling', shape, 'plaster', false)

  /** Where a wall of a storey ends: at the slab over it, or at the roof. */
  const topOf = (level: number) => {
    const { name, shift, thick } = stack[level]
    const over = stack[level + 1]
    return (x: number, z: number) => {
      let best = -Infinity
      for (const [dx, dz] of around) best = Math.max(best, (over?.slabs.at(x + dx, z + dz) || -Infinity) - thick)
      if (best > -Infinity) return best
      for (const [dx, dz] of around) best = Math.max(best, roofs.at(x + dx, z + dz) || -Infinity)
      if (best > -Infinity) return best
      return (over ? slabOf(over.name) + over.shift(x, z) : slabOf(name) + shift(x, z) + USUAL) - thick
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
    const under = addFloor(faces, { drawing, floor: name, dark, top, slabs, shift, bare, outdoors, shell, mask, seen })
    if (!over) return under
    const shown = ([x, , z]: Spot) => !mask || mask.has(x, z)
    const lower = ([x, y, z]: Spot): Spot => [x, y - thick, z]
    for (const shape of over.shapes) if (shown(shape[0])) faces.put('ceiling', shape.map(lower), 'plaster', false)
    // The upright edges of the slab where it stops at an open hall.
    for (const [a, b] of outline(over.shapes)) {
      const run = Math.hypot(b[0] - a[0], b[2] - a[2])
      if (run < 0.05 || !shown(a)) continue
      const [x, z, u, w] = [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2, (b[2] - a[2]) / run / 2, (b[0] - a[0]) / run / 2]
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
  // The drawing leaves narrow gaps in the floor, along the edges of ramps and under some walls.
  if (!small)
    standing.gaps().each((x, z, height) => {
      const [y, by] = [height - 0.03, 1.5 * CELL]
      const corners: Spot[] = [
        [x - by, y, z - by],
        [x + by, y, z - by],
        [x + by, y, z + by],
        [x - by, y, z + by],
      ]
      faces.put('floor', corners, 'plate')
    })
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
    // The flight up from this floor shows in its well. The ones over that hardly do.
    if (level === start + 1) next.round(1).each(open.set)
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
    if (open.size()) add(level, open)
  }
  if (closed) addShell(faces, shell, floor, standing, topOf(start))
  addHalls(faces, floor)
  return faces.parts({ glass: 0.75, 'outside-glass': 0.75 })
}

/** The tall halls as they are measured. What the map thins out to look past is solid here, but for the glass. */
function addHalls(faces: Collector, floor: Storey) {
  for (const hall of halls) {
    // The Sport Centre's hall shows from all of its levels.
    const own = isLevel(floor) ? storeysWith(floor).find((level) => level in hall.floors) : floor
    if (!own || hall.floors[own] === undefined) continue
    const shift = hall.floors[own] - (isLevel(floor) ? zeroOf(floor) - zeroOf('1') : 0)
    for (const { corners, material, normal } of hallFaces(hall, own)) {
      // Over the drawing's own floor.
      const lift = Math.abs(normal[2]) > 0.99 ? 0.012 : 0
      const shape = corners.map(([t, u, h]): Spot => {
        const [x, z] = fromHall(hall, t, u)
        return [x, h + shift + lift, z]
      })
      faces.put(isGlass(material) ? 'glass' : 'halls', shape, material, normal[2] > -0.5)
    }
  }
}
