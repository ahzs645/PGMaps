/**
 * The ground under the 3D view's centre, read from the tile's own 1 m DTM, for lowering the points
 * onto the flat map. Lowered by the tile's lowest elevation alone, ground stood up to 200 m above
 * the map, and a tilted view drew the points that far off the map under them (40 m at zoom 21 and
 * 22°). No DOM or network access.
 */
import { sourceCell, sourceValue, toMetric, type SourceGrid } from '@/lib/lidar/sourceGrids'

/** Half the square of DTM cells read round the centre, in metres. */
export const VIEW_GROUND_RADIUS_M = 4

/** The ground moves the points only once it has changed by this much, as each move rewrites them all. */
export const VIEW_GROUND_STEP_M = 1

/** The median ground elevation within `radius` metres of a point, or null off the tile or over a hole. */
export function groundNear(grid: SourceGrid, lon: number, lat: number, radius = VIEW_GROUND_RADIUS_M) {
  const [x, y] = toMetric(lon, lat)
  const values: number[] = []
  for (let dy = -radius; dy <= radius; dy += grid.resolution)
    for (let dx = -radius; dx <= radius; dx += grid.resolution) {
      const value = sourceValue(grid, sourceCell(grid, x + dx, y + dy))
      if (value !== null) values.push(value)
    }
  if (values.length === 0) return null
  values.sort((a, b) => a - b)
  const middle = values.length >> 1
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2
}

/** The ground to draw at: the new reading once it has moved a whole step, else the one in use. */
export function nextViewGround(current: number | null, reading: number | null) {
  if (reading === null) return current
  const rounded = Math.round(reading / VIEW_GROUND_STEP_M) * VIEW_GROUND_STEP_M
  return current !== null && Math.abs(rounded - current) < VIEW_GROUND_STEP_M ? current : rounded
}
