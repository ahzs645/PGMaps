/**
 * Whether each LidarBC DEM tile under a road's area can hold elevations there, by the coverage page's
 * area check (`src/lib/lidar/lidarBcAreaCoverage.ts`). Its own module, loaded when the dialog lists
 * tiles, so the overlay library stays out of the designer's first load.
 *
 * No DOM and no network: `fetch` is passed in.
 */
import { readAreaIndex } from '@/lib/lidar/lidarBcArea'
import { areaCoverage, type TileVerdict } from '@/lib/lidar/lidarBcAreaCoverage'
import { LIDAR_BC_DEM_PRODUCTS } from './lidarBcDem'
import type { Coordinate } from './types'

/** How much of the area a listed DEM tile can hold elevations over, from its survey's point-cloud tiles. */
export interface LidarBcDemEvidence {
  verdict: TileVerdict
  /** Share of the tile's part of the area under its survey's point-cloud tiles; `null` when it cannot be checked. */
  withPointClouds: number | null
}

/**
 * The shared area check (`src/lib/lidar/lidarBcAreaCoverage.ts`, the LiDAR coverage page's) for the DEM
 * tiles under `ring`, keyed by each tile's link. A sheet whose survey has no point-cloud tile under the
 * area is likely empty there, as 093i003 is under the reference block's roads.
 */
export async function lidarBcDemEvidence(
  ring: readonly Coordinate[],
  fetcher: typeof fetch,
  signal?: AbortSignal,
): Promise<Map<string, LidarBcDemEvidence>> {
  const closed = ring.length && ring[0] !== ring.at(-1) ? [...ring, ring[0]] : [...ring]
  const shape = { type: 'Polygon' as const, coordinates: [closed.map(([x, y]) => [x, y])] }
  const index = await readAreaIndex(shape, fetcher, signal, LIDAR_BC_DEM_PRODUCTS)
  const coverage = areaCoverage(shape, index)
  return new Map(
    coverage.tiles
      .filter((t) => t.productId !== 'pointcloud' && typeof t.tile.properties.s3Url === 'string')
      .map((t) => [t.tile.properties.s3Url!, { verdict: t.verdict, withPointClouds: t.withPointClouds }]),
  )
}
