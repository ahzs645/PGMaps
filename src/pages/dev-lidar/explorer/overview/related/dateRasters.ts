import { numericDomain, resolveContinuousScale } from '@pgmaps/geo-toolkit/scales'
import { resolveRamp } from '../../attributes'
import { plotFrame, surveyProducts, type Frame, type Product, type SurveyRasters } from '../../rasters/products'
import type { SurveyPair } from './dateData'

const order = ['chm', 'dsm', 'dtm'] as const

/** Only compare observed, coincident native pixels. A missing cell is distinct from a zero residual. */
export function gridDifference(pre: Float64Array, post: Float64Array) {
  if (pre.length !== post.length) throw Error('The source grid lengths differ.')
  const values = new Float64Array(pre.length).fill(NaN)
  let sum = 0,
    valid = 0
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(pre[i]) || !Number.isFinite(post[i])) continue
    values[i] = post[i] - pre[i]
    sum += values[i]
    valid++
  }
  const median = numericDomain(values, [0.5, 0.5])?.[0] ?? null
  return { values, valid, median, mean: valid ? sum / valid : null, domain: numericDomain(values) }
}

function match(key: keyof SurveyRasters, frame: Frame, pre: Product, post: Product) {
  const grid = pre.grid,
    other = post.grid
  if (
    !grid ||
    !other ||
    grid.west !== other.west ||
    grid.north !== other.north ||
    grid.width !== other.width ||
    grid.height !== other.height ||
    grid.resolution !== other.resolution
  )
    return null
  const delta = gridDifference(pre.values, post.values)
  const bounds = [...(pre.domain ?? []), ...(post.domain ?? [])]
  const common = bounds.length ? resolveRamp([Math.min(...bounds), Math.max(...bounds)], pre.ramp) : null
  const span = delta.domain ? Math.max(...delta.domain.map(Math.abs)) : 0
  const contrast = delta.domain
    ? resolveContinuousScale({
        domain: [-span, span],
        colors: ['#912e09', '#f18f43', '#f4f0e3', '#4897ca', '#19468b'],
      })
    : null
  return { key, frame, grid, pre, post, delta, common, contrast }
}
export type RasterPair = NonNullable<ReturnType<typeof match>>

/** Keep original grids separate from the loaded point preview and from independently derived canopy proxies. */
export function matchDateRasters(pair: SurveyPair) {
  const [a, b] = pair.samples.map((s) => s.cloud)
  const layers: RasterPair[] = []
  if (!a.rasters || !b.rasters) return { layers }
  const frame = plotFrame(a),
    other = plotFrame(b)
  if (frame.crs !== other.crs || frame.west !== other.west || frame.north !== other.north)
    return { layers, warning: 'The native raster origins or coordinate systems differ.' }
  const pre = surveyProducts(a.rasters, a.id, frame),
    post = surveyProducts(b.rasters, b.id, other)
  const skipped: string[] = []
  for (const key of order) {
    if (!a.rasters[key] && !b.rasters[key]) continue
    const first = pre.layers[key],
      second = post.layers[key]
    const layer = first && second ? match(key, frame, first, second) : null
    if (!layer) skipped.push(key.toUpperCase())
    else layers.push(layer)
  }
  return {
    layers,
    warning: skipped.length ? 'Missing or incompatible source grids for ' + skipped.join(', ') + '.' : undefined,
  }
}

export type Zoom = 1 | 2 | 4

/** Integer crop around the selected pixel. All readouts remain in source row and column coordinates. */
export function cropGrid({ width, height }: RasterPair['grid'], zoom: Zoom, cell: number | null) {
  const w = Math.ceil(width / zoom),
    h = Math.ceil(height / zoom)
  const cx = cell === null ? Math.floor(width / 2) : cell % width
  const cy = cell === null ? Math.floor(height / 2) : Math.floor(cell / width)
  const x = Math.min(width - w, Math.max(0, cx - Math.floor(w / 2)))
  const y = Math.min(height - h, Math.max(0, cy - Math.floor(h / 2)))
  return { x, y, w, h }
}

export function pickGrid({ width }: RasterPair['grid'], crop: ReturnType<typeof cropGrid>, u: number, v: number) {
  const x = crop.x + Math.max(0, Math.min(crop.w - 1, Math.floor(u * crop.w)))
  const y = crop.y + Math.max(0, Math.min(crop.h - 1, Math.floor(v * crop.h)))
  return x + width * y
}

export function stepGrid({ width, height }: RasterPair['grid'], cell: number | null, key: string) {
  if (key === 'Escape') return null
  if (key === 'Home') return 0
  if (key === 'End') return width * height - 1
  const i = cell ?? Math.floor(width / 2) + width * Math.floor(height / 2)
  switch (key) {
    case 'ArrowUp':
      return i < width ? i : i - width
    case 'ArrowDown':
      return i >= width * (height - 1) ? i : i + width
    case 'ArrowLeft':
      return i % width === 0 ? i : i - 1
    case 'ArrowRight':
      return i % width === width - 1 ? i : i + 1
  }
}
