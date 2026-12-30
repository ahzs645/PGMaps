import type { SatelliteGrid } from '../imagery/satelliteGrid'
import { precedingScan } from './change'

// Integer offsets only. ACHA samples are about 10 km at nadir, often
// duplicated off nadir. Fitting fractional offsets would imply extra detail.
export const PATCH_RADIUS = 7
const SEARCH = 4
const STRIDE = 9
const MARGIN = PATCH_RADIUS + 2 * SEARCH
const MIN_PAIRS = Math.ceil(0.8 * (2 * PATCH_RADIUS + 1) ** 2)
const MIN_SPREAD = 500 // metres, standard deviation in each patch
const MIN_R = 0.85
const MIN_GAP = 0.04

/** Cell centres and displacements in the original south-first GOES crop. */
export interface PatternMatch {
  x: number
  y: number
  dx: number
  dy: number
  correlation: number
  separation: number
}

export interface MotionPair {
  current: SatelliteGrid
  previous: SatelliteGrid
}

export interface PatternAnalysis {
  tested: number
  matches: PatternMatch[]
  message?: string
}

const valid = (value: number) => value >= 0 && value <= 20_000

/** Zero-mean normalized cross-correlation using the intersection of the
 * two masks for every moment. No zeros or gap-filling for missing tops. */
function correlation(a: Float32Array, b: Float32Array, width: number, start: number, end: number) {
  let n = 0,
    sumA = 0,
    sumB = 0,
    aa = 0,
    bb = 0,
    ab = 0
  for (let row = -PATCH_RADIUS; row <= PATCH_RADIUS; row++) {
    const offset = row * width
    for (let col = -PATCH_RADIUS; col <= PATCH_RADIUS; col++) {
      const u = a[start + offset + col]
      const v = b[end + offset + col]
      if (!valid(u) || !valid(v)) continue
      n++
      sumA += u
      sumB += v
      aa += u * u
      bb += v * v
      ab += u * v
    }
  }
  if (n < MIN_PAIRS) return NaN
  const va = n * aa - sumA * sumA
  const vb = n * bb - sumB * sumB
  if (Math.min(va, vb) < (n * MIN_SPREAD) ** 2) return NaN
  return (n * ab - sumA * sumB) / Math.sqrt(va * vb)
}

function peak(a: Float32Array, b: Float32Array, width: number, index: number) {
  let best = -Infinity,
    next = -Infinity,
    dx = 0,
    dy = 0
  // Include the stationary alternative. A missing rival must never make a
  // displacement appear more convincing, especially near the edge of a gap.
  const still = correlation(a, b, width, index, index)
  if (!Number.isFinite(still) || still > 1 - MIN_GAP) return null
  const side = SEARCH * 2 + 1
  const scores = new Float64Array(side * side)
  let i = 0
  for (let y = -SEARCH; y <= SEARCH; y++) {
    for (let x = -SEARCH; x <= SEARCH; x++) {
      const r = x === 0 && y === 0 ? still : correlation(a, b, width, index, index + x + y * width)
      scores[i++] = r
      if (r > best) {
        next = best
        best = r
        dx = x
        dy = y
      } else if (r > next) next = r
    }
  }
  // Reject an unresolved peak, a stationary best fit, or a maximum on the
  // search perimeter that could indicate motion outside our search range.
  if (best < MIN_R || best - next < MIN_GAP || (!dx && !dy) || Math.max(Math.abs(dx), Math.abs(dy)) === SEARCH)
    return null
  const center = (dy + SEARCH) * side + dx + SEARCH
  for (let y = -1; y <= 1; y++)
    for (let x = -1; x <= 1; x++) if (!Number.isFinite(scores[center + x + y * side])) return null
  return { dx, dy, correlation: Math.min(best, 1), separation: best - next }
}

function matchAt({ previous, current }: MotionPair, x: number, y: number): PatternMatch | null {
  const { width, heights: a } = previous
  const b = current.heights
  const index = y * width + x
  if (!valid(a[index]) || !valid(b[index])) return null
  const forward = peak(a, b, width, index)
  if (!forward) return null
  const { dx, dy } = forward
  // A marker must not pass across an empty cell in either retrieval.
  const steps = 4 * Math.max(Math.abs(dx), Math.abs(dy))
  for (let step = 1; step <= steps; step++) {
    const i = index + Math.round((dx * step) / steps) + Math.round((dy * step) / steps) * width
    if (!valid(a[i]) || !valid(b[i])) return null
  }
  const reverse = peak(b, a, width, index + dx + dy * width)
  if (!reverse || reverse.dx !== -dx || reverse.dy !== -dy) return null
  return { x, y, ...forward, separation: Math.min(forward.separation, reverse.separation) }
}

function agrees(p: PatternMatch, q: PatternMatch) {
  return (
    p !== q &&
    Math.abs(p.x - q.x) <= STRIDE &&
    Math.abs(p.y - q.y) <= STRIDE &&
    p.dx * q.dx + p.dy * q.dy > 0 &&
    (p.dx - q.dx) ** 2 + (p.dy - q.dy) ** 2 <= 1
  )
}

function spacing(grid: SatelliteGrid, row: number) {
  const [west, south, east, north] = grid.bounds
  const lat = south + ((row + 0.5) * (north - south)) / grid.height
  const eastKm =
    ((east < west ? east + 360 - west : east - west) * 111.32 * Math.cos((lat * Math.PI) / 180)) / grid.width
  const northKm = ((north - south) * 111.32) / grid.height
  return { eastKm, northKm }
}

/** This displacement describes height texture in the image. It cannot
 * identify a storm or a parcel of air. Search only regional grids. */
export function analyzePatterns(pair: MotionPair): PatternAnalysis {
  const { current, previous } = pair
  const { width, height } = current
  const empty = (message: string) => ({ tested: 0, matches: [], message })
  if (
    !precedingScan(current, previous) ||
    [current, previous].some((g) => g.heights.length !== width * height) ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width > 256 ||
    height > 256
  )
    return empty('Choose two consecutive scans of the same area.')
  if (Math.min(width, height) <= 2 * MARGIN) return empty('Choose a larger area to compare neighbouring patches.')
  let tested = 0
  const candidates: PatternMatch[] = []
  for (let y = MARGIN; y < height - MARGIN; y += STRIDE) {
    const { eastKm, northKm } = spacing(current, y)
    // The crop is capped at 256 cells per axis. At continental scales a
    // single sample can span many times the expected shift in ten minutes.
    if (!(Math.min(eastKm, northKm) >= 5 && Math.max(eastKm, northKm) <= 18)) continue
    for (let x = MARGIN; x < width - MARGIN; x += STRIDE) {
      tested++
      const match = matchAt(pair, x, y)
      if (match) candidates.push(match)
    }
  }
  if (!tested) return empty('Choose a regional area with grid spacing near 10 km.')
  const matches = candidates.filter((p) => candidates.some((q) => agrees(p, q)))
  matches.sort((a, b) => b.correlation - a.correlation)
  return { matches, tested }
}

/** Linear position of an accepted patch centre within the pair. Deliberately
 * clamp to its endpoints and do not synthesize intermediate cloud heights. */
export function patternPosition(match: PatternMatch, phase: number) {
  const t = Math.max(0, Math.min(1, phase))
  return { x: match.x + t * match.dx, y: match.y + t * match.dy }
}

export function displacement(grid: SatelliteGrid, match: PatternMatch) {
  const { eastKm, northKm } = spacing(grid, match.y + match.dy / 2)
  const east = match.dx * eastKm
  const north = match.dy * northKm
  const heading = Math.round((Math.atan2(east, north) * 4) / Math.PI)
  const direction = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][(heading + 8) % 8]
  return { eastKm, northKm, direction, km: Math.hypot(east, north) }
}
