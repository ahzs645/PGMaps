import type { SourceVoxelsData } from '../../columns/sourceGrid'
import type { SurveyPair } from './dateData'

export const BAND_HEIGHT = 0.5
export const MEASURES = { cubes: 'Occupied cubes', returns: 'Returns', share: 'Share of included returns' }
export type Measure = keyof typeof MEASURES

/** An in-range band with no entries has zero recorded occupied cubes. Never assign a count
 * to an individual unrecorded location, or to a height beyond this product's declared bands. */
function bandCounts({ ids, counts, summary }: SourceVoxelsData, sourceCount: number) {
  const { grid, band_count, point_accounting } = summary
  if (
    summary.metric !== 'point_count' ||
    summary.height_reference !== 'metres above DTM' ||
    summary.voxel_size_m.some((size) => size !== BAND_HEIGHT) ||
    ids.length !== summary.occupied_voxels ||
    counts.length !== ids.length ||
    sourceCount !== point_accounting.read ||
    !point_accounting.included
  )
    throw Error('The published cube counts or height reference are incompatible.')
  const plane = grid.width * grid.height
  const bands = Array.from({ length: band_count }, () => ({ cubes: 0, returns: 0, share: 0 }))
  let included = 0
  for (let i = 0; i < ids.length; i++) {
    const band = bands[Math.floor(ids[i] / plane)]
    if (!band || !counts[i] || counts[i] === summary.nodata) throw Error('Invalid occupied cube in the source profile.')
    band.cubes++
    band.returns += counts[i]
    included += counts[i]
  }
  if (included !== point_accounting.included)
    throw Error('The profile total differs from the published included returns.')
  for (const band of bands) band.share = (100 * band.returns) / included
  return { summary, bands }
}

/** The loader validated the sparse address order and source totals. Keep each flight's denominator. */
export function voxelProfiles(pair: SurveyPair) {
  const [pre, post] = pair.samples
  const a = pre.cloud.voxels,
    b = post.cloud.voxels
  if (!a || !b) return null
  const { grid: first } = a.summary,
    { grid: second } = b.summary
  if (
    first.width !== second.width ||
    first.height !== second.height ||
    first.transform.some((v, i) => v !== second.transform[i])
  )
    throw Error('The two source voxel grids cover different positions.')
  const sides = [bandCounts(a, pre.cloud.sourceCount), bandCounts(b, post.cloud.sourceCount)] as const
  return { sides, length: Math.max(...sides.map((s) => s.bands.length)) }
}
export type Profiles = NonNullable<ReturnType<typeof voxelProfiles>>

export function profileLimit(data: Profiles, key: Measure, first: number) {
  let high = 0
  for (const { bands } of data.sides) for (let i = first; i < bands.length; i++) high = Math.max(high, bands[i][key])
  if (!high) return 1
  const step = 10 ** (Math.floor(Math.log10(high)) - 1)
  return Math.ceil(high / step) * step
}

/** Map a fraction from the top of the plot to a native band, including both chart edges. */
export function profileLevel(fromTop: number, first: number, length: number) {
  return Math.min(length - 1, Math.max(first, first + Math.floor((1 - fromTop) * (length - first))))
}
