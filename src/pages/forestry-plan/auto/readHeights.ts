/**
 * Ground heights for one block: NRCan's 1 m bare-earth LiDAR where it covers the block, else the
 * terrain tiles, about 20 m across. Only a box round the block is asked for.
 */
import { demTileRange } from '@pgmaps/geo-toolkit/terrain'
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { Shape } from '@/lib/geo/albersOverlay'
import { loadElevationGrid } from '@/lib/forestry/terrain/demLoader'
import { roadProjection } from '../../dev-forestry-roads/terrain'
import type { Heights } from './relief'

/** Past the block, so slopes and gullies at its edge are seen whole. */
const RIM_M = 120
/** LiDAR with more of the box missing than this is not used: half a slope map misleads. */
const LEAST_COVER = 98
/** About how far apart the heights behind the terrain tiles are here. */
const TILE_CELL_M = 20

async function lidarHeights(block: Shape, signal?: AbortSignal): Promise<Heights | undefined> {
  // Large, and most blocks' pages never need it at once.
  const { detailWindow, loadHrdemArea } = await import('../../dev-forestry-roads/hrdem')
  const points = (block.type === 'Polygon' ? block.coordinates : block.coordinates.flat()).flat() as [number, number][]
  const window = detailWindow(points, RIM_M)
  if (window.problem) return
  const { metadata, coveragePercent } = await loadHrdemArea(window, signal ?? new AbortController().signal)
  const raster = metadata.raster
  if (!raster || coveragePercent < LEAST_COVER) return
  const { origin, width, height, values } = raster
  const projection = roadProjection(3979)
  return {
    lidar: true,
    cellM: 1,
    at: (x, y) => {
      const [px, py] = projection.forward([...albersToLngLat(x, y)])
      const col = Math.round(px - origin[0])
      const row = Math.round(origin[1] - py)
      return col < 0 || row < 0 || col >= width || row >= height ? NaN : (values[row * width + col] ?? NaN)
    },
  }
}

export async function readHeights(block: Shape, signal?: AbortSignal): Promise<Heights> {
  const lidar = await lidarHeights(block, signal).catch(() => {
    // None is published here, or it did not answer. The coarser ground still does, and says so.
    signal?.throwIfAborted()
    return undefined
  })
  if (lidar) return lidar
  const points = (block.type === 'Polygon' ? block.coordinates : block.coordinates.flat()).flat()
  const at = points.map(([lng, lat]) => lngLatToAlbers(lng, lat))
  const [west, south] = albersToLngLat(
    Math.min(...at.map((p) => p[0])) - RIM_M,
    Math.min(...at.map((p) => p[1])) - RIM_M,
  )
  const [east, north] = albersToLngLat(
    Math.max(...at.map((p) => p[0])) + RIM_M,
    Math.max(...at.map((p) => p[1])) + RIM_M,
  )
  const { grid } = await loadElevationGrid({ range: demTileRange([west, south, east, north], 13, 60), signal })
  return { lidar: false, cellM: TILE_CELL_M, at: (x, y) => grid.elevationAt(...albersToLngLat(x, y)) }
}
