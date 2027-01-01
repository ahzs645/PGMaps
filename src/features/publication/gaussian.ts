import type { Bounds } from './projection'
import type { Sample, Surface } from './spatial'

/** KernSmooth::bkde2D truncates each one-dimensional Gaussian at this many standard deviations. */
export const GAUSSIAN_CUTOFF = 3.4
const MAX_SIDE = 720
const MAX_VISITS = 60_000_000

function dimensions(spanX: number, spanY: number, bandwidth: number) {
  // Whole cells per sigma make the cut-off reproducible. Reserve both end
  // nodes, rounding and a zero cell beyond each side of the padded surface.
  const span = Math.max(spanX, spanY) / bandwidth + 2 * GAUSSIAN_CUTOFF
  for (let steps = Math.floor((MAX_SIDE - 4) / span); steps >= 5; steps--) {
    const cellSize = bandwidth / steps
    const radius = Math.floor(GAUSSIAN_CUTOFF * steps)
    const pad = radius + 1
    const cols = Math.ceil(spanX / cellSize) + 1
    const rows = Math.ceil(spanY / cellSize) + 1
    const width = cols + 2 * pad
    const height = rows + 2 * pad
    // After the first pass only one axis has expanded. Bound both orders so
    // rotating a study by 90 degrees leaves the resolution unchanged.
    const work = (cols * rows + Math.max(width * rows, height * cols)) * (2 * radius + 1)
    if (width <= MAX_SIDE && height <= MAX_SIDE && work <= MAX_VISITS)
      return { width, height, cellSize, radius, pad, steps }
  }
  throw Error('Increase the Gaussian bandwidth or narrow the study area to resolve at least 5 cells per σ.')
}

// All nonzero bins are padded by at least half the kernel length on the
// axis being convolved, so no contribution wraps or crosses a raster edge.
function convolve(input: Float64Array, output: Float64Array, kernel: Float64Array, stride: number) {
  const offset = ((kernel.length - 1) / 2) * stride
  for (let i = 0; i < input.length; i++) {
    const mass = input[i]
    if (mass === 0) continue
    for (let k = 0, j = i - offset; k < kernel.length; k++, j += stride) output[j] += mass * kernel[k]
  }
}

/**
 * Linearly binned Gaussian KDE in projected metres. Bandwidth is σ.
 * Discrete normalization preserves total weight over the full padded grid.
 * No study polygon, boundary correction or post-clipping rescaling is applied.
 */
export function gaussianSurface(points: Sample[], bounds: Bounds, bandwidth: number): Surface {
  const [west, south, east, north] = bounds
  if (!Number.isFinite(bandwidth) || bandwidth <= 0) throw Error('Use a positive Gaussian bandwidth in metres.')
  if (!bounds.every(Number.isFinite) || east < west || north < south)
    throw Error('Check the projected Gaussian study bounds.')
  if (points.length > 50_000) throw Error('Filter the layer to 50,000 observations or fewer for print.')
  let total = 0
  for (const { x, y, value } of points) {
    if (!(x >= west && x <= east && y >= south && y <= north))
      throw Error('Gaussian observations must lie inside the projected study bounds.')
    if (!Number.isFinite(value) || value < 0) throw Error('Gaussian KDE weights must be finite and non-negative.')
    total += value
  }
  if (!total) throw Error('KDE needs at least one positive weight.')
  if (!Number.isFinite(total)) throw Error('Gaussian KDE overflow. Rescale the weights.')

  const { width, height, cellSize, radius, pad, steps } = dimensions(east - west, north - south, bandwidth)
  const originX = west - (pad + 0.5) * cellSize
  const originY = north + (pad + 0.5) * cellSize
  const perKm2 = 1_000_000 / cellSize ** 2
  if (!Number.isFinite(perKm2) || !perKm2 || !Number.isFinite(originX) || !Number.isFinite(originY))
    throw Error('Check the Gaussian bandwidth and projected coordinates.')

  // Distribute each observation over its four surrounding cell centres.
  // The first unpadded centre is exactly (west, north).
  const cells = new Float64Array(width * height)
  for (const { x, y, value } of points) {
    const u = (x - west) / cellSize
    const v = (north - y) / cellSize
    const col = Math.floor(u)
    const row = Math.floor(v)
    const dx = u - col
    const dy = v - row
    const i = (row + pad) * width + col + pad
    cells[i] += value * (1 - dx) * (1 - dy)
    cells[i + 1] += value * dx * (1 - dy)
    cells[i + width] += value * (1 - dx) * dy
    cells[i + width + 1] += value * dx * dy
  }

  const kernel = Float64Array.from({ length: 2 * radius + 1 }, (_, i) => Math.exp(-0.5 * ((i - radius) / steps) ** 2))
  const sum = kernel.reduce((a, b) => a + b, 0)
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum
  const intermediate = new Float64Array(cells.length)
  convolve(cells, intermediate, kernel, 1)
  cells.fill(0)
  convolve(intermediate, cells, kernel, width)
  const values = Array.from(cells, (mass) => mass * perKm2)
  if (values.some((v) => !Number.isFinite(v)) || !values.some((v) => v > 0))
    throw Error('Gaussian KDE is outside the numeric range. Rescale the weights.')
  return { width, height, originX, originY, cellSize, values }
}
