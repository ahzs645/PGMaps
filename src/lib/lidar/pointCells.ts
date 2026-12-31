import type { NativeBox } from './largeLaz'

/** Native projected metres. A batch needs at most 512 KiB, even for very large extents. */
const MAX_SIDE = 2048
export function pointCells(box: NativeBox) {
  const width = box[2] - box[0],
    height = box[3] - box[1]
  if (!Number.isFinite(width + height) || width < 0 || height < 0) throw Error('Invalid point cloud extent')
  const cell = Math.max(2, Math.ceil(Math.max(width, height) / MAX_SIDE))
  return {
    kind: 'coverage' as const,
    box,
    cell,
    cols: Math.max(1, Math.ceil(width / cell)),
    rows: Math.max(1, Math.ceil(height / cell)),
  }
}
export type PointCells = ReturnType<typeof pointCells>
export const emptyCells = (g: PointCells) => new Uint8Array(Math.ceil((g.rows * g.cols) / 8))

/** Include points on the far boundary in the last cell without wrapping into the next row. */
export function pointCell(g: PointCells, x: number, y: number) {
  const [west, south, east, north] = g.box
  if (!(x >= west && x <= east && y >= south && y <= north)) return -1
  return (
    Math.min(g.rows - 1, Math.floor((north - y) / g.cell)) * g.cols +
    Math.min(g.cols - 1, Math.floor((x - west) / g.cell))
  )
}
