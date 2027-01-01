import { readAnalysisGrid, sourceCell, sourceValue, toMetric, type SourceGrid } from '@/lib/lidar/sourceGrids'
import { notAsked, readFamily } from '@/lib/state/reads'
import { GROUND_CLASSES } from '../../types'
import { timedRead, type LidarReadFailure } from '../reads'

export type GroundRaster = 'confidence' | 'support'
export const noGroundRead = notAsked<SourceGrid, LidarReadFailure>('lidar:ground-idle')

/** The preview stays visible even when the source raster is unavailable for inspection. */
export const groundGridAtom = readFamily('lidar:ground', ({ base, raster }: { base: string; raster: GroundRaster }) =>
  timedRead(
    (fetch, signal) =>
      readAnalysisGrid(
        base,
        raster === 'confidence' ? 'ground-confidence.tif' : 'ground-support-distance.tif',
        fetch,
        signal,
      ),
    {
      timeoutMs: 30_000,
      timedOut: 'Ground grid timed out. Click to retry.',
      failed: () => 'Ground grid unavailable. Click to retry.',
    },
  ),
)

export function groundReading(grid: SourceGrid, raster: GroundRaster, lon: number, lat: number) {
  const [x, y] = toMetric(lon, lat)
  const value = sourceValue(grid, sourceCell(grid, x, y))
  if (value === null) return 'Outside the observed footprint'
  if (raster === 'support') return `${value.toFixed(1)} m to nearest ground cell · 1 m source grid`
  const label = GROUND_CLASSES[value - 1]
  return label ? `${label} ground · 1 m source cell` : 'Unknown ground class'
}
