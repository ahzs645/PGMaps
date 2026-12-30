import { NETWORKS, networkOf, type Relief } from './cityModel'
import type { CityMain, XY } from './sceneData'
import { meshHeight } from './terrain'

/** Keep the drawing tier parallel to the terrain. In grid coordinates each
 * triangle boundary is an integer x, z or x + z. Sort crossings in the
 * source direction so the plan distance and dash phase stay continuous. */
export function networkPath(grid: Relief, main: CityMain) {
  return drapedPath(grid, main.path, -NETWORKS[networkOf(main)].level)
}

/** Follow a polyline over the rendered mesh at a constant vertical offset in metres. */
export function drapedPath(grid: Relief, path: XY[], offset: number) {
  const { spacing, side } = grid
  const half = (side - 1) / 2
  const points: [number, number, number][] = []
  function add(x: number, z: number) {
    points.push([x, meshHeight(grid, x, z) + offset, z])
  }
  const cuts: number[] = []
  function cross(a: number, b: number) {
    const high = Math.max(a, b)
    for (let k = Math.floor(Math.min(a, b)) + 1; k < high; k++) cuts.push((k - a) / (b - a))
  }
  if (path.length) add(...path[0])
  for (let i = 1; i < path.length; i++) {
    const [x, z] = path[i - 1],
      [endX, endZ] = path[i]
    if (x === endX && z === endZ) continue
    cuts.length = 0
    cross(x / spacing + half, endX / spacing + half)
    cross(z / spacing + half, endZ / spacing + half)
    cross((x + z) / spacing + 2 * half, (endX + endZ) / spacing + 2 * half)
    cuts.sort((a, b) => a - b)
    let previous = 0
    for (const t of cuts) {
      // A crossing at a grid vertex can appear on all three axes.
      if (t - previous < 1e-9 || t > 1 - 1e-9) continue
      add(x + t * (endX - x), z + t * (endZ - z))
      previous = t
    }
    add(endX, endZ)
  }
  return points
}
