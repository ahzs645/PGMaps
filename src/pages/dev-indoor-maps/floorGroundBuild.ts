/**
 * Works out `campus-floor-ground.bin`: the highest that the ground may be under Floor 1 while it is open
 * (`floorGround.ts` has what for).
 *
 * Under the closed buildings the ground fills Floor 1 up to the terraces. Under an open floor it stays below the slab.
 * Beside the open air it is as high as the ground there, so that nothing of it changes outside the walls.
 */
import { fill } from './groundGradeBuild'
import { gradedHeight, gradeGrid, type Grade } from './groundLimits'
import type { DisplayFloor } from './mapFloors'
import { lngLat } from './mercator'

const { west, north, step, columns, rows, base } = gradeGrid
const CELLS = columns * rows
/** The ground stays this far under a floor, clear of its slab. */
const UNDER = 0.4
/** Floor 1's drawing goes this far under and over its own height, with the cut walls of its raised parts. */
const RANGE = [-1.6, 2.8] as const
/** Metres from one cell to the next. */
const CELL = 0.5
/** The steepest ramp, as metres of height for each metre. */
const SLOPE = 0.2
/** A place without a floor that is smaller than this, in cells, is a hole in the drawing and not a court. */
const HOLE = 160
/** Cells in from the open air that keep the height of the ground outside, as far at a slanting wall as at a straight one. */
const RIM = 2

/** Metres of height for each metre of a flat triangle, by its corners in cells. Zero for an upright one, which covers no cell. */
export function slope([[ax, ay, ah], [bx, by, bh], [cx, cy, ch]]: readonly (readonly [number, number, number])[]) {
  const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
  if (Math.abs(area) < 1e-6) return 0
  const east = ((bh - ah) * (cy - ay) - (ch - ah) * (by - ay)) / area
  const south = ((ch - ah) * (bx - ax) - (bh - ah) * (cx - ax)) / area
  return Math.hypot(east, south) / CELL
}

/** Gives the holes in a floor the height of the lowest floor beside them. Under a ramp there is no slab, and the ground stood there. */
function closeHoles(slab: Float32Array) {
  const seen = new Uint8Array(CELLS)
  for (let first = 0; first < CELLS; first++) {
    if (seen[first] || slab[first] !== Infinity) continue
    const hole = [first]
    seen[first] = 1
    let lowest = Infinity
    for (const cell of hole)
      for (const next of [cell - 1, cell + 1, cell - columns, cell + columns]) {
        if (slab[next] !== Infinity) lowest = Math.min(lowest, slab[next] ?? Infinity)
        else if (!seen[next]) {
          seen[next] = 1
          hole.push(next)
        }
      }
    if (hole.length < HOLE) for (const cell of hole) slab[cell] = lowest
  }
}

/** `floor` is Floor 1 as it is drawn, and `grade` and `heights` the ground on the grid. */
export function floorGround(
  { positions, indices, frame }: Pick<DisplayFloor, 'positions' | 'indices' | 'frame'>,
  floor1: number,
  grade: Grade,
  heights: Float32Array,
) {
  const cellAt = ([lng, lat]: readonly number[]) => [(lng - west) / step[0] - 0.5, (north - lat) / step[1] - 0.5]
  /** The lowest that Floor 1 is drawn over a cell. */
  const slab = new Float32Array(CELLS).fill(Infinity)
  for (let i = 0; i < indices.length; i += 3) {
    const corners = [0, 1, 2].map((k) => {
      const v = 3 * indices[i + k]
      const [x, y] = cellAt(lngLat([positions[v] + frame.origin[0], positions[v + 1] + frame.origin[1]]))
      return [x, y, positions[v + 2] / frame.metre] as const
    })
    const ups = corners.map(([, , height]) => height)
    if (Math.min(...ups) < floor1 + RANGE[0] || Math.min(...ups) > floor1 + RANGE[1]) continue
    // Level floors and ramps. Without the ramps the ground stood through them, up to the terrace.
    if (slope(corners) > SLOPE) continue
    fill(corners, (cell, height) => (slab[cell] = Math.min(slab[cell], height)))
  }
  closeHoles(slab)
  const near = (cell: number, reach: number, visit: (other: number, away: number) => void) => {
    for (let row = -reach; row <= reach; row++)
      for (let column = -reach; column <= reach; column++) visit(cell + row * columns + column, Math.hypot(row, column))
  }
  const outside = (cell: number) =>
    gradedHeight(
      grade,
      west + ((cell % columns) + 0.5) * step[0],
      north - (Math.floor(cell / columns) + 0.5) * step[1],
      heights[cell],
    )
  const caps = new Uint16Array(CELLS)
  slab.forEach((own, cell) => {
    if (own === Infinity) return
    let lowest: number = own
    near(cell, 1, (other) => (lowest = Math.min(lowest, slab[other])))
    let most = lowest - UNDER
    near(cell, RIM, (other, away) => {
      if (away > RIM || slab[other] !== Infinity) return
      const height = outside(other)
      if (!Number.isNaN(height)) most = Math.max(most, height)
    })
    caps[cell] = Math.round((most - base) * 100)
  })
  return caps
}
