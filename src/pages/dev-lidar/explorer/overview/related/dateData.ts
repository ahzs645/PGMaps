import { numericDomain } from '@pgmaps/geo-toolkit/scales'
import type { ContinuousScale } from '@pgmaps/geo-toolkit/scales'
import type { PointSceneProps } from '@pgmaps/geo-toolkit/visualizations/react'
import type { Cloud } from '../../cloud'
import type { Range } from '../../attributes'
import { REVELSTOKE, type SurveyId } from './surveys'

export interface SurveySample {
  cloud: Cloud
  record: (typeof REVELSTOKE)[SurveyId]
  /** Horizontal shift from the native origin to the first survey's origin. Z stays normalized. */
  shift: [number, number]
}
export interface SurveyPair {
  samples: [SurveySample, SurveySample]
}
interface PointSample extends SurveySample {
  heights: Float32Array
  /** R-7 quantiles across every loaded point, independent of the graphics budget. */
  median: number
  p95: number
}
export interface SurveyPoints extends SurveyPair {
  samples: [PointSample, PointSample]
  domain: Range
  bounds: PointSceneProps['bounds']
  rgb: boolean
}
export type SeriesIndex = 0 | 1
export const DRAW_LIMIT = 300000

/** Validate and order the two records without walking point buffers for grid-only comparisons. */
export function surveyPair(cloud: Cloud, other: Cloud): SurveyPair {
  const [pre, post] = cloud.id === '3792' ? [cloud, other] : [other, cloud]
  if (pre.id !== '3792' || post.id !== '3793') throw Error('This comparison requires Revelstoke surveys 3792 and 3793.')
  const sample = (c: Cloud, id: SurveyId): SurveySample => {
    if (c.crs !== 26911 || !c.origin.every(Number.isFinite) || c.local?.normalized === false)
      throw Error('Both surveys need normalized height and NAD83 / UTM 11N coordinates.')
    const count = c.ids.length
    if (!count || c.positions.length !== count * 3 || !Number.isSafeInteger(c.sourceCount) || c.sourceCount < count)
      throw Error('Survey ' + id + ' has incomplete point data.')
    const shift: [number, number] = [c.origin[0] - pre.origin[0], c.origin[1] - pre.origin[1]]
    return { cloud: c, record: REVELSTOKE[id], shift }
  }
  return { samples: [sample(pre, '3792'), sample(post, '3793')] }
}

/** Point-only statistics are computed on the first visit to the linked 3D scenes. */
export function preparePoints(pair: SurveyPair): SurveyPoints {
  const bounds: SurveyPoints['bounds'] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  const sample = ({ cloud: c, record, shift }: SurveySample): PointSample => {
    const count = c.ids.length
    const heights = new Float32Array(count)
    for (let row = 0; row < count; row++) {
      const k = 3 * row
      const x = Math.fround(c.positions[k] + shift[0]),
        y = Math.fround(c.positions[k + 1] + shift[1]),
        z = c.positions[k + 2]
      if (!Number.isFinite(x + y + z)) throw Error('Survey ' + record.id + ' has invalid coordinates.')
      heights[row] = z
      bounds[0] = Math.min(bounds[0], x)
      bounds[1] = Math.min(bounds[1], y)
      bounds[2] = Math.min(bounds[2], z)
      bounds[3] = Math.max(bounds[3], x)
      bounds[4] = Math.max(bounds[4], y)
      bounds[5] = Math.max(bounds[5], z)
    }
    const [median, p95] = numericDomain(heights, [0.5, 0.95])!
    return { cloud: c, record, shift, heights, median, p95 }
  }
  const samples: SurveyPoints['samples'] = [sample(pair.samples[0]), sample(pair.samples[1])]
  return {
    samples,
    domain: [bounds[2], bounds[5]],
    bounds,
    rgb: samples.every(({ cloud: c }) => c.rgb?.length === c.positions.length),
  }
}

export function prepareDates(cloud: Cloud, other: Cloud) {
  return preparePoints(surveyPair(cloud, other))
}

export interface HeightBand {
  low: number
  high: number
  last: boolean
  counts: [number, number]
  shares: [number, number]
}
export const contains = (z: number, band: HeightBand) =>
  z >= band.low && (z < band.high || (band.last && z === band.high))

/** Fixed shared edges; include small signed residuals and close the last interval at its upper edge. */
export function heightBands(pair: SurveyPoints, step: 1 | 2 | 5) {
  const [lo, hi] = pair.domain
  const first = Math.floor(lo / step) * step
  const count = Math.max(1, Math.ceil((hi - first) / step))
  if (!Number.isSafeInteger(count) || count > 1000) throw Error('The height range is too wide for these survey bands.')
  const bands = Array.from(
    { length: count },
    (_, i): HeightBand => ({
      low: first + i * step,
      high: first + (i + 1) * step,
      last: i === count - 1,
      counts: [0, 0],
      shares: [0, 0],
    }),
  )
  pair.samples.forEach(({ heights }, side) => {
    for (const z of heights) bands[Math.min(count - 1, Math.floor((z - first) / step))].counts[side]++
    for (const band of bands) band.shares[side] = band.counts[side] / heights.length
  })
  return bands
}

/** The band filter and decimation preserve the source row used for inspection. */
export function dateGeometry(
  pair: SurveyPoints,
  side: SeriesIndex,
  band: HeightBand | null,
  scale: ContinuousScale | null,
  budget = DRAW_LIMIT,
) {
  if (!Number.isSafeInteger(budget) || budget < 1) throw Error('Choose a positive whole point budget.')
  if (!scale && !pair.rgb) throw Error('Both surveys need RGB for this display.')
  const { cloud, heights, shift } = pair.samples[side]
  const count = band ? band.counts[side] : heights.length
  const draw = Math.min(count, budget)
  const indices = new Uint32Array(draw)
  // The native pair shares an origin. Keep the immutable source buffers for the full view.
  if (!band && draw === count && !shift[0] && !shift[1]) {
    const colors = scale ? new Uint8Array(cloud.positions.length) : cloud.rgb!
    for (let i = 0; i < count; i++) {
      indices[i] = i
      if (scale) scale.writeRgb(colors, i * 3, heights[i])
    }
    return { positions: cloud.positions, colors, indices, count }
  }
  const positions = new Float32Array(3 * draw)
  const colors = new Uint8Array(3 * draw)
  let j = 0,
    eligible = 0
  for (let i = 0; i < heights.length && j < draw; i++) {
    const z = heights[i]
    if (band && !contains(z, band)) continue
    if (eligible++ !== Math.floor((j * count) / draw)) continue
    const from = i * 3,
      to = j * 3
    positions[to] = cloud.positions[from] + shift[0]
    positions[to + 1] = cloud.positions[from + 1] + shift[1]
    positions[to + 2] = z
    if (scale) scale.writeRgb(colors, to, z)
    else for (let k = 0; k < 3; k++) colors[to + k] = cloud.rgb![from + k]
    indices[j++] = i
  }
  return { positions, colors, indices, count }
}
