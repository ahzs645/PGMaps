import type { Plot } from '../../../../crates/lidar-occlusion/web/analyze.mjs'
import type { PointSource } from '../imports/types'

export type { Plot }
export type Request = { file: File | null; size: number; seconds: number }
export type Reply = { plot: Plot } | { error: string }
export const examplePlot: Request = { file: null, size: 0.5, seconds: 0.05 }
export const maxBytes = 32 * 1024 * 1024
export const maxPoints = 500_000

/** A streamed source or a sampled overview cannot supply intact return groups. */
export function importedPlot(point: PointSource | null) {
  if (
    !point?.file ||
    point.kind !== 'file' ||
    point.thinned ||
    point.file.size > maxBytes ||
    (point.pointCount ?? 0) > maxPoints
  )
    return null
  return point.file
}

export const classes = [
  { label: 'Unobserved', color: '#152e39', meaning: 'No return or modelled ray' },
  { label: 'Occluded', color: '#ffa662', meaning: 'Only behind a last return' },
  { label: 'Empty', color: '#48778a', meaning: 'Beam crossed without a hit' },
  { label: 'Filled', color: '#66e4b3', meaning: 'Contains a recorded return' },
]
export function trackRms(track: Float64Array) {
  let weight = 0,
    sum = 0
  for (let i = 0; i < track.length; i += 8) {
    weight += track[i + 6]
    sum += track[i + 6] * track[i + 7] ** 2
  }
  return Math.sqrt(sum / weight)
}

/** Top row is high Z for a section, north for a plan. X is always fastest. */
export function sliceCell(plot: Plot, plan: boolean, slice: number, col: number, row: number) {
  const [nx, ny, nz] = plot.shape
  const y = plan ? ny - row - 1 : slice
  const z = plan ? slice : nz - row - 1
  return col + nx * (y + ny * z)
}
