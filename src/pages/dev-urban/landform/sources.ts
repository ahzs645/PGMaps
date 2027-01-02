import type { ElevationSource } from '@pgmaps/geo-toolkit/grids'
import { loadElevationGrid } from '@/lib/forestry/terrain/demLoader'
import { demResolutionMeters, demTileRange, MIN_DEM_ZOOM, DEFAULT_DEM_ZOOM } from '@/lib/forestry/terrain/terrain'
import { pointInPolygon } from '@pgmaps/geo-toolkit/calculations'
import { DEMO_BOUNDS, demoTerrain, loadRaster, loadLidarTerrain } from '../../dev-forestry-roads/terrain'
import { ROOF_BOUNDS } from '../data'
import type { BBox } from '../types'

export const SOURCE_LABELS = {
  plots: 'UNBC plot medians · 50 m',
  demo: 'Synthetic hillside',
  streets: 'Street elevations',
  regional: 'Regional DEM',
  lidar: 'UNBC LiDAR · 1 m',
  geotiff: 'Local GeoTIFF',
} as const
/** Inside every corner of the published 1 m tile (`bounds_wgs84` in its `summary.json`), 99.8% supported. */
export const LIDAR_BOUNDS: BBox = [-122.825, 53.8875, -122.8, 53.9]

export type SourceKind = keyof typeof SOURCE_LABELS
export type Surface = {
  kind: SourceKind
  name: string
  source: ElevationSource
  datum: string
  /** Grid spacing in metres. An analytic example has no native resolution. */
  spacing: number | null
  warning?: string
}

/** The finest terrain published for a site: 1 m LiDAR only where it covers the site whole. */
export function defaultSource([w, s, e, n]: BBox): SourceKind {
  const [left, bottom, right, top] = LIDAR_BOUNDS
  if (w >= left && s >= bottom && e <= right && n <= top) return 'lidar'
  return onPlots([w, s, e, n]) ? 'plots' : 'demo'
}
/** Some of the 50 m LiDAR plots fall in the site. */
export const onPlots = ([w, s, e, n]: BBox) =>
  w < ROOF_BOUNDS[2] && s < ROOF_BOUNDS[3] && e > ROOF_BOUNDS[0] && n > ROOF_BOUNDS[1]

export function maskSite(source: ElevationSource, site: GeoJSON.Polygon): ElevationSource {
  return {
    elevationAt(lon, lat) {
      return pointInPolygon(site, lon, lat) ? source.elevationAt(lon, lat) : NaN
    },
  }
}

/** Fit the existing training hillside to the site. Its heights and slopes are illustrative. */
export function exampleSurface([w, s, e, n]: BBox): Surface {
  const [left, bottom, right, top] = DEMO_BOUNDS
  return {
    kind: 'demo',
    name: SOURCE_LABELS.demo,
    datum: 'Synthetic metres',
    spacing: null,
    warning: 'Example terrain fitted to the site. All heights and slopes are synthetic.',
    source: {
      elevationAt(lon, lat) {
        return demoTerrain.elevationAt(
          left + ((lon - w) / (e - w)) * (right - left),
          bottom + ((lat - s) / (n - s)) * (top - bottom),
        )
      },
    },
  }
}

/** At most 36 Terrarium tiles, with a small margin for the bilinear sampler. */
export function regionalRequest(bounds: BBox) {
  const latitude = (bounds[1] + bounds[3]) / 2
  for (let zoom = DEFAULT_DEM_ZOOM; zoom >= MIN_DEM_ZOOM; zoom--) {
    const spacing = demResolutionMeters(latitude, zoom)
    const range = demTileRange(bounds, zoom, spacing)
    if (range.tileCount <= 36) return { range, spacing }
  }
  throw Error('Choose a smaller area for regional terrain.')
}

export async function regionalSurface(
  bounds: BBox,
  signal: AbortSignal,
  onProgress: (message: string) => void,
): Promise<Surface> {
  const { range, spacing } = regionalRequest(bounds)
  const { grid, missingTileCount } = await loadElevationGrid({
    range,
    signal,
    onProgress: (count, total) => onProgress(`Reading terrain tiles · ${count} of ${total}`),
  })
  if (missingTileCount === range.tileCount)
    throw Error('Terrain tiles were unavailable. Try again or choose a local source.')
  return {
    kind: 'regional',
    name: `AWS Terrain Tiles · Terrarium z${range.zoom}`,
    datum: 'Mixed sources, vertical datum unverified',
    source: grid,
    spacing,
    warning: missingTileCount
      ? `${missingTileCount} of ${range.tileCount} terrain tiles unavailable. Gaps stay empty.`
      : undefined,
  }
}

export async function fileSurface(file: File, datum: string): Promise<Surface> {
  const { metadata, source } = await loadRaster(file, datum)
  return {
    kind: 'geotiff',
    name: metadata.name,
    datum: metadata.verticalReference,
    spacing: metadata.resolutionM,
    source,
  }
}

export async function lidarSurface(signal: AbortSignal, onProgress: (message: string) => void): Promise<Surface> {
  const { metadata, source } = await loadLidarTerrain(signal, onProgress)
  return {
    kind: 'lidar',
    name: metadata.name,
    source,
    datum: metadata.verticalReference,
    spacing: metadata.resolutionM,
  }
}

export async function loadSurface(
  request: { kind: SourceKind; extent: BBox | null; upload: { file: File; datum: string } | null },
  signal: AbortSignal,
  onProgress: (message: string) => void,
) {
  if (request.kind === 'geotiff' && request.upload) return fileSurface(request.upload.file, request.upload.datum)
  if (request.kind === 'lidar') return lidarSurface(signal, onProgress)
  if (request.kind === 'regional' && request.extent) return regionalSurface(request.extent, signal, onProgress)
  const { plotSurface, streetSurface } = await import('./interpolation')
  signal.throwIfAborted()
  if (request.kind === 'plots') return plotSurface(signal)
  if (request.kind === 'streets' && request.extent) return streetSurface(request.extent, signal)
  throw Error('Choose an elevation source.')
}
