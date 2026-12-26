/**
 * One floor of the main buildings for someone who stands on it: `indoorParts`. The same drawings as the map's open
 * floors, but with their cut walls carried up to the slab over them, a ceiling, and the closed buildings' windows.
 * Heights are those of the floor's drawing (`storeys.ts`). No DOM and no map.
 */
import type { Floor } from '../campus'
import type { ClosedFaces } from '../floorOutside'
import { fromHall, hallFaces } from '../hallFrames'
import { halls } from '../indoorMaterials'
import { collector, type Collector, type Spot } from './indoorFaces'
import { addFloor, around, outline, plates, type FloorDrawing } from './indoorFloor'
import { clearOfHalls, hallRoofs, roofsOver } from './indoorRoofs'
import { addShell, isGlass, shellFaces } from './indoorShell'
import { mainFrame } from './outdoors'
import type { Part } from './part'
import { CELL, heightGrid, SLAB, slabOf, storeyDrop, type HeightGrid } from './storeys'

export { indoorWays, type IndoorWay } from './indoorWays'
export { outdoorsDrop } from './storeys'
export type { FloorDrawing } from './indoorFloor'

export interface IndoorInput {
  floor: Floor
  /** The floors' drawings as the map loads them: this one, and those over it for ceilings and open halls. */
  drawings: Partial<Record<Floor, FloorDrawing>>
  /** `closedFaces` of `closedBuildings.ts`, in real materials. Without it the floor has no outside walls. */
  closed?: ClosedFaces
  dark?: boolean
}

/** How far round an open hall the floors over it are drawn, in cells of `heightGrid`. */
const ROUND = 14
/** A stair well is narrower than this on each side of its middle, and shows no more than itself. */
const NARROW = 4
/** What a room under a roof has over it where the roof is not known. */
const USUAL = 3
const upward: Floor[] = ['B', '1', '2', '3', '4']

/**
 * The parts: `floor`, `walls`, `ceiling`, `halls`, `glass`, and the closed buildings as `outside` and `outside-glass`.
 * The last two stand for the outdoors' own `building-main`, which has no openings.
 */
export function indoorParts({ floor, drawings, closed, dark = false }: IndoorInput): Part[] {
  const faces = collector(mainFrame, dark)
  const stack = upward.flatMap((name) => {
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
  const shell = closed ? clearOfHalls(shellFaces(closed, floor), floor, own) : []
  const { roofs, ceilings } = roofsOver(shell, stack[start].slabs)
  const high = heightGrid()
  for (const { shape } of own)
    for (let k = 2; k < shape.length; k++) high.add([shape[0], shape[k - 1], shape[k]], 'high')
  high.each(roofs.set)
  for (const shape of ceilings) faces.put('ceiling', shape, 'plaster', false)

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
  /** One storey, whole or what is in `mask`, with the slab over it. Returns the heights that one stands on. */
  const add = (level: number, mask?: HeightGrid) => {
    const { name, drawing, shift, slabs, thick } = stack[level]
    const over = stack[level + 1]
    const bare = (x: number, z: number) =>
      around.every(([dx, dz]) => !over?.slabs.has(x + dx, z + dz) && !roofs.has(x + dx, z + dz))
    // Of a floor that is seen through a hall, what has any floor under it could be a stair well.
    const outdoors = (x: number, z: number) =>
      !!closed && (mask ? stack.every((storey) => !storey.slabs.has(x, z)) : !slabs.has(x, z))
    const seen = level > start ? 'below' : 'above'
    const top = topOf(level)
    const under = addFloor(faces, { drawing, floor: name, dark, top, slabs, shift, bare, outdoors, mask, seen })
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
  const wide = (cells: HeightGrid) => cells.round(ROUND + NARROW, NARROW)

  const standing = add(start)
  // The drawing leaves narrow gaps in the floor, along the edges of ramps and under some walls.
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
  for (let level = start + 1; level < stack.length; level++) {
    const next = heightGrid()
    stack[level - 1].slabs.each((x, z, height) => {
      if (!stack[level].slabs.has(x, z) && !(roofs.at(x, z) < height + 6)) next.set(x, z, height)
    })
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
function addHalls(faces: Collector, floor: Floor) {
  for (const hall of halls) {
    const shift = hall.floors[floor]
    if (shift === undefined) continue
    for (const { corners, material, normal } of hallFaces(hall, floor)) {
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
