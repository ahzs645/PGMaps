/** PGMaps layer labels, stream presets and exploratory outlet policy. */
import { streamThresholdCounts } from '@pgmaps/geo-toolkit/analysis/whitebox'
import { cellIndexAt, type Coordinate, type SurfaceGrid } from '@/lib/watershed/surfaceGrid'

export {
  whiteboxDirections as toolkitDirections,
  terrainDerivatives,
  drainageNetwork,
  drainageBasin,
  type WhiteboxCommand,
  type WhiteboxTool,
} from '@pgmaps/geo-toolkit/analysis/whitebox'

export const TERRAIN_LAYERS = {
  dem: ['Bare earth', 'm'],
  slope: ['Slope', '°'],
  aspect: ['Aspect', '°'],
  hillshade: ['Hillshade', 'intensity'],
  profile_curvature: ['Profile curvature', '1/m'],
  plan_curvature: ['Plan curvature', '1/m'],
  fill_depressions: ['Filled elevation', 'm'],
  d8_pointer: ['D8 flow direction', 'code'],
  d8_flow_accum: ['Flow accumulation', 'cells'],
  extract_streams: ['Streams', 'mask'],
  strahler_stream_order: ['Strahler order', 'order'],
  watershed_from_raster_pour_points: ['Watershed', 'mask'],
} as const
export type TerrainLayer = keyof typeof TERRAIN_LAYERS
export const STREAM_THRESHOLDS_HA = [0.5, 1, 2, 5]
export const OUTLET_SEARCH_M = 25
export const TERRAIN_NODATA = -9999

/** A fixed point always means the containing cell. An automatic example is only a suggestion. */
export function chooseOutlet(grid: SurfaceGrid, area: ArrayLike<number>, xy: Coordinate | null) {
  if (xy) {
    const i = cellIndexAt(grid, ...xy)
    if (!(area[i] > 0)) throw Error('The outlet is outside valid ground. Check the DEM’s projected coordinates.')
    return i
  }
  const margin = Math.min(30, Math.floor(Math.min(grid.width, grid.height) / 4))
  let best = -1
  for (let y = margin; y < grid.height - margin; y++) {
    for (let x = margin; x < grid.width - margin; x++) {
      const i = y * grid.width + x
      if (area[i] > (area[best] ?? 0)) best = i
    }
  }
  if (best < 0) throw Error('No valid interior outlet. Enter the coordinates of a measured cell or run terrain only.')
  return best
}

export function streamSensitivity(
  grid: SurfaceGrid,
  cells: Float64Array,
  streams: ArrayLike<number>,
  threshold: number,
) {
  return streamThresholdCounts(grid, cells, streams, threshold, STREAM_THRESHOLDS_HA)
}
