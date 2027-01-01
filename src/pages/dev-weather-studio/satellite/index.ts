import type { SatelliteGrid } from '../imagery/satellite'
import type { SatelliteVolume } from './types'
export { CLOUD_HEIGHT_STOPS, cloudHeightColor, type SatelliteData, type SatelliteVolume } from './types'
export { CloudChangePanel } from './CloudChangePanel'
export { usePreviousCloudScan } from './usePreviousCloudScan'

const DEPTH = 64
const TOP_KM = 20

/**
 * Render the GOES ABI height retrieval as a single antialiased surface. Keep
 * the original horizontal grid and its no-retrieval gaps intact. Colour,
 * picking and summaries use the unquantized altitude, never radar dBZ.
 */
export function satelliteVolume(grid: SatelliteGrid): SatelliteVolume {
  const { width, height, time, site, source, sourceUrl, startTime, endTime } = grid
  const [west, south, east, north] = grid.bounds
  const size = width * height
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 256 ||
    height > 256 ||
    grid.heights.length !== size
  ) {
    throw new Error('Invalid GOES cloud-top grid dimensions.')
  }
  const heights = new Float32Array(size).fill(NaN)
  const cloud = new Uint8Array(size * DEPTH)
  for (let column = 0; column < size; column++) {
    const km = grid.heights[column] / 1000
    if (!(km >= 0 && km <= TOP_KM)) continue
    heights[column] = km
    // Split one sample across its two neighbouring voxel centres. Every
    // retrieved column has total weight 255 regardless of altitude.
    const z = Math.max(0, Math.min(DEPTH - 1, (km / TOP_KM) * DEPTH - 0.5))
    const lower = Math.floor(z)
    const upperWeight = Math.round(255 * (z - lower))
    cloud[column + lower * size] = 255 - upperWeight
    if (upperWeight) cloud[column + (lower + 1) * size] = upperWeight
  }
  return {
    width,
    height,
    depth: DEPTH,
    // Domain dimensions in the 3D scene require increasing x. Retain the
    // short eastward interval when GOES-West looks across the date line.
    bounds: [west, south, east < west ? east + 360 : east, north],
    bottomKm: 0,
    topKm: TOP_KM,
    site,
    time,
    endTime,
    sourceUrl,
    surfaceFlow: grid.surfaceFlow,
    upperWind: grid.upperWind,
    // A non-radar grid has zero valid reflectivity samples.
    data: new Uint8Array(cloud.length),
    satellite: { heights, cloud, source, startTime, endTime },
  }
}
