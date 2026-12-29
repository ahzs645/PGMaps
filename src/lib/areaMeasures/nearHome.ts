import { PointIndex } from '@/lib/cityAccess/geo'
import type { CityAccess, LonLat, RideNetwork } from '@/lib/cityAccess/types'

/** Metres that count as near home: about five minutes on foot. */
export const NEAR_HOME = 400

/** Where a block's people set out from. `share` is each point's part of the block. */
export type HomePoint = { block: number; share: number; point: LonLat }

/** The street points City access starts its trips from, or a block's middle where it has none. */
export function homePoints({ blocks }: Pick<CityAccess, 'blocks'>, { lon, lat, homes }: RideNetwork): HomePoint[] {
  const placed = new Set(homes.block)
  return [
    ...homes.node.map((node, i) => ({
      block: homes.block[i],
      share: homes.share[i],
      point: [lon[node] / 1e5, lat[node] / 1e5] as LonLat,
    })),
    ...blocks.center.flatMap((point, block) => (placed.has(block) ? [] : [{ block, share: 1, point }])),
  ]
}

/**
 * For each block, what `figure` makes of the points within a walk of its homes, by their places in `points`.
 * A block is the mean of its starting points. Null where none of them has a figure.
 */
export function nearHome<K extends string>(
  homes: readonly HomePoint[],
  blocks: number,
  points: LonLat[],
  figure: (near: number[]) => Record<K, number | null>,
): Record<K, (number | null)[]> {
  const index = new PointIndex(points)
  const sums = new Map<K, { sum: number; share: number }[]>()
  for (const { block, share, point } of homes) {
    const figures = figure(index.within(point, NEAR_HOME).map((found) => found.index))
    for (const key of Object.keys(figures) as K[]) {
      const rows = sums.get(key) ?? Array.from({ length: blocks }, () => ({ sum: 0, share: 0 }))
      sums.set(key, rows)
      const value = figures[key]
      if (value === null) continue
      rows[block].sum += value * share
      rows[block].share += share
    }
  }
  return Object.fromEntries(
    Array.from(sums, ([key, rows]) => [key, rows.map(({ sum, share }) => (share ? sum / share : null))]),
  ) as Record<K, (number | null)[]>
}
