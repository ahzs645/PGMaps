import { drawnDepth, pathLength, type Relief } from './cityModel'
import type { CityMain, XY } from './sceneData'
import { meshHeight } from './terrain'

/** Keep a main's depth measured from the terrain. In grid coordinates each
 * triangle boundary is an integer x, z or x + z. Sort crossings in the
 * source direction so the plan distance and dash phase stay continuous. */
export function networkPath(grid: Relief, main: CityMain) {
  return drapedPath(grid, main.path, below(drawnDepth(main)))
}

/** Offsets for `drapedPath` from metres below the ground. */
export const below = ([start, end]: readonly [number, number]) => [-start, -end] as const

/** Follow a polyline over the rendered mesh at a vertical offset in metres, which runs evenly from its value at the
 * start to its value at the end. */
export function drapedPath(grid: Relief, path: XY[], [start, end]: readonly [number, number]) {
  const { spacing, side } = grid
  const half = (side - 1) / 2
  const points: [number, number, number][] = []
  const slope = start === end ? 0 : (end - start) / (pathLength(path) || 1)
  let walked = 0
  function add(x: number, z: number, station: number) {
    points.push([x, meshHeight(grid, x, z) + start + slope * station, z])
  }
  const cuts: number[] = []
  function cross(a: number, b: number) {
    const high = Math.max(a, b)
    for (let k = Math.floor(Math.min(a, b)) + 1; k < high; k++) cuts.push((k - a) / (b - a))
  }
  if (path.length) add(...path[0], 0)
  for (let i = 1; i < path.length; i++) {
    const [x, z] = path[i - 1],
      [endX, endZ] = path[i]
    if (x === endX && z === endZ) continue
    cuts.length = 0
    cross(x / spacing + half, endX / spacing + half)
    cross(z / spacing + half, endZ / spacing + half)
    cross((x + z) / spacing + 2 * half, (endX + endZ) / spacing + 2 * half)
    cuts.sort((a, b) => a - b)
    const length = Math.hypot(endX - x, endZ - z)
    let previous = 0
    for (const t of cuts) {
      // A crossing at a grid vertex can appear on all three axes.
      if (t - previous < 1e-9 || t > 1 - 1e-9) continue
      add(x + t * (endX - x), z + t * (endZ - z), walked + t * length)
      previous = t
    }
    walked += length
    add(endX, endZ, walked)
  }
  return points
}
