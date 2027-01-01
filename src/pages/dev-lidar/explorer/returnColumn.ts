import type { Cloud } from './cloud'
import { sourceColumnAtOffset } from './columns/sourceScene'

/** Locate the full survey column at a sample XY. An XY match cannot identify individual returns. */
export function returnColumn({ origin, xy, voxels }: Pick<Cloud, 'origin' | 'xy' | 'voxels'>, index: number) {
  if (!voxels || !xy || !Number.isFinite(xy[2 * index]) || !Number.isFinite(xy[2 * index + 1])) return null
  const { width, height, transform } = voxels.summary.grid
  const [west, step, , north, , dy] = transform
  // The validated transform is north-up. Translate its edges into the exact local XY frame
  // before binning to avoid rounding onto an adjacent cell near a projected boundary.
  const x = Math.floor((xy[2 * index] - (west - origin[0])) / step)
  const y = Math.floor((north - origin[1] - xy[2 * index + 1]) / -dy)
  if (x < 0 || x >= width || y < 0 || y >= height) return { step, cell: null }
  const { total, bands } = sourceColumnAtOffset(voxels, y * width + x)
  const counts = bands.length ? { returns: total, cubes: bands.length } : null
  return { step, cell: { column: x + 1, row: y + 1, counts } }
}
