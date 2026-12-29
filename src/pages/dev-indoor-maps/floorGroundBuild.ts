/**
 * Works out `campus-floor-ground.bin`: the highest that the ground may be under Floor 1 while it is open
 * (`floorGround.ts` has what for).
 *
 * Under the closed buildings the ground fills Floor 1 up to the terraces. Under an open floor it stays below the slab.
 * Beside the open air it is as high as the ground there, so that nothing of it changes outside the walls.
 */
import { fill } from './groundGradeBuild'
import { gradedHeight, gradeGrid, type Grade } from './groundLimits'
import type { DisplayFloor, Frame } from './mapFloors'
import { lngLat } from './mercator'

const { west, north, step, columns, rows, base } = gradeGrid
const CELLS = columns * rows
/** The ground stays this far under a floor, clear of its slab. */
const UNDER = 0.4
/** Floor 1's drawing goes this far under and over its own height, with the cut walls of its raised parts. */
const RANGE = [-1.6, 2.8] as const
/** Cells in from the open air that keep the height of the ground outside, as far at a slanting wall as at a straight one. */
const RIM = 2
/** Cells that it goes in under a building that stands whole, whose wall is what one sees there. */
const NEXT = 3

/**
 * `floor` is Floor 1 as it is drawn, `standing` the plan of the buildings that stay whole on it, as triangles in the
 * main plan, and `grade` and `heights` the ground on the grid.
 */
export function floorGround(
  { positions, indices, frame }: Pick<DisplayFloor, 'positions' | 'indices' | 'frame'>,
  floor1: number,
  standing: readonly (readonly (readonly [x: number, z: number])[])[],
  plan: Pick<Frame, 'at'>,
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
    if (Math.max(...ups) - Math.min(...ups) > 0.01) continue
    if (ups[0] < floor1 + RANGE[0] || ups[0] > floor1 + RANGE[1]) continue
    fill(corners, (cell, height) => (slab[cell] = Math.min(slab[cell], height)))
  }
  const whole = new Uint8Array(CELLS)
  for (const triangle of standing)
    fill(
      triangle.map(([x, z]) => {
        const [a, b] = cellAt(plan.at(x, z))
        return [a, b, 0] as const
      }),
      (cell) => (whole[cell] = 1),
    )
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
      if (away > RIM || slab[other] !== Infinity || whole[other]) return
      const height = outside(other)
      if (!Number.isNaN(height)) most = Math.max(most, height)
    })
    caps[cell] = Math.round((most - base) * 100)
  })
  for (let cell = 0; cell < CELLS; cell++) {
    if (!whole[cell] || caps[cell]) continue
    let most = Infinity
    near(cell, NEXT, (other) => {
      if (slab[other] !== Infinity) most = Math.min(most, slab[other] - UNDER)
    })
    if (most !== Infinity) caps[cell] = Math.round((most - base) * 100)
  }
  return caps
}
