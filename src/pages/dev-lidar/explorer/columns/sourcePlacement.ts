import type { Cloud } from '../cloud'
import { plotFrame, surveyProducts } from '../rasters/products'
import type { Bounds } from '../sceneData'
import { sourceRanges } from './sourceScene'
import type { SourceVoxelsData } from './sourceGrid'

/**
 * The height the returns give the terrain under each column, or null without the survey's own 1 m terrain grid in its
 * original registration. Bands are measured above that terrain and the returns above a smoother one, so the
 * difference has to be added before the two line up.
 */
export function columnLift(cloud: Cloud): Float32Array | null {
  const { id, rasters, voxels } = cloud
  if (!voxels || !rasters?.dtm || cloud.local) return null
  const frame = plotFrame(cloud)
  const dtm = surveyProducts({ dtm: rasters.dtm }, id, frame).layers.dtm
  const { grid, height_reference } = voxels.summary
  const [west, size, , north] = grid.transform
  // The Nazko half-metre products start half a metre east of their terrain raster.
  const start = id === 'nazko' ? 0.5 : 0
  if (
    !dtm?.valid ||
    !dtm.grid ||
    dtm.grid.resolution !== 1 ||
    height_reference !== 'metres above DTM' ||
    size !== 0.5 ||
    grid.width !== frame.width * 2 - 1 ||
    grid.height !== frame.height * 2 - 1 ||
    north !== frame.north ||
    west !== frame.west + start
  )
    return null
  const lift = new Float32Array(grid.width * grid.height)
  for (let row = 0; row < grid.height; row++)
    for (let col = 0; col < grid.width; col++) {
      const value = dtm.values[Math.floor((row + 0.5) * size) * frame.width + Math.floor(start + (col + 0.5) * size)]
      // Without a terrain value the column stays where its own heights put it.
      if (Number.isFinite(value)) lift[row * grid.width + col] = value
    }
  return lift
}

/** Where the source grid stands in the plot's local metres. */
export function sourcePlacement(cloud: Cloud, data: SourceVoxelsData) {
  const { grid } = data.summary
  const size = data.summary.voxel_size_m[0]
  const east = grid.transform[0] - cloud.origin[0],
    north = grid.transform[3] - grid.height * size - cloud.origin[1]
  const columns = columnLift(cloud)
  let low = 0,
    high = 0
  for (const value of columns ?? []) {
    low = Math.min(low, value)
    high = Math.max(high, value)
  }
  const box = sourceRanges(data).bounds
  const bounds: Bounds = [box[0] + east, box[1] + north, box[2] + low, box[3] + east, box[4] + north, box[5] + high]
  return { east, north, columns, bounds }
}
export type SourcePlacement = ReturnType<typeof sourcePlacement>

/** Move the centres of `sourceGeometry` into the scene. Heights stay on the grid, with the lift of each beside them. */
export function placeCentres(
  centres: Float32Array,
  indices: Uint32Array,
  data: SourceVoxelsData,
  { east, north, columns }: SourcePlacement,
) {
  const plane = data.summary.grid.width * data.summary.grid.height
  const grid = new Float32Array(centres.length),
    points = new Float32Array(centres.length)
  const lift = columns ? new Float32Array(indices.length) : undefined
  for (let i = 0; i < indices.length; i++) {
    const rise = columns ? columns[data.ids[indices[i]] % plane] : 0
    if (lift) lift[i] = rise
    points[3 * i] = grid[3 * i] = centres[3 * i] + east
    points[3 * i + 1] = grid[3 * i + 1] = centres[3 * i + 1] + north
    grid[3 * i + 2] = centres[3 * i + 2]
    points[3 * i + 2] = centres[3 * i + 2] + rise
  }
  return { grid, points, lift }
}
