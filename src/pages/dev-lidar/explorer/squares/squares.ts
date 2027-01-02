import { toMetric } from '@/lib/lidar/sourceGrids'
import { geographic } from '../../imports/coordinates'

/**
 * LiDAR BC tile 093G086 in 50 m squares. They continue the grid of the seven inventory cores, and share its IDs: "13-21"
 * is the fourteenth square from the west and the twenty-second from the south. The cores open from files on this site.
 * Every other square is read from the published point cloud of the tile.
 */
export const SQUARE = 50
export const TILE_CRS = 3157
/** Southwest corner of square 0-0, as in scripts/lidar/build_tree_inventory.py. */
export const GRID_ORIGIN = [511450, 5971000] as const
/** Identifies the published cloud these squares are read from. */
export const TILE_SOURCE = 'bc-093g086-ept'
export const TILE_RETURNS = 84_608_005
/** Squares from west to east and from south to north that are inside the tile. */
export const COLUMNS = 34
export const ROWS = 29

const squareId = /^(\d{1,3})-(\d{1,3})$/
export function inGrid(id: string) {
  const [, column, row] = squareId.exec(id) ?? []
  // One spelling each: a plot is known by its ID.
  return !!row && +column < COLUMNS && +row < ROWS && id === +column + '-' + +row
}
export function squareOrigin(id: string): [number, number] {
  const [column, row] = id.split('-').map(Number)
  return [GRID_ORIGIN[0] + column * SQUARE, GRID_ORIGIN[1] + row * SQUARE]
}
/** The square at a place on the map, or null outside the tile. It can be a core. */
export function squareAt(longitude: number, latitude: number) {
  const [x, y] = toMetric(longitude, latitude)
  const column = Math.floor((x - GRID_ORIGIN[0]) / SQUARE),
    row = Math.floor((y - GRID_ORIGIN[1]) / SQUARE)
  return column >= 0 && row >= 0 && column < COLUMNS && row < ROWS ? column + '-' + row : null
}
/** The edge of all squares, in degrees. */
export function tileEdge(): [number, number][] {
  const [w, s] = GRID_ORIGIN
  const [e, n] = [w + COLUMNS * SQUARE, s + ROWS * SQUARE]
  return [
    [w, s],
    [e, s],
    [e, n],
    [w, n],
    [w, s],
  ].map((at) => geographic(at, 'EPSG:' + TILE_CRS) as [number, number])
}
