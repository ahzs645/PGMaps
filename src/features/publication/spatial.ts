import { fsum } from 'd3'
import type { Bounds, XY } from './projection'

export type Sample = { x: number; y: number; value: number; index: number }
export interface Surface {
  width: number
  height: number
  originX: number
  originY: number
  cellSize: number
  values: (number | null)[]
}

const MAX_VISITS = 60_000_000

function checkDistance(distance: number) {
  if (!Number.isFinite(distance) || distance <= 0) throw Error('Choose a positive, finite distance in metres.')
}

function average(values: number[]) {
  if (values.every((v) => v === values[0])) return values[0]
  const total = fsum(values)
  const mean = Number.isFinite(total) ? total / values.length : fsum(values, (v) => v / values.length)
  if (!Number.isFinite(mean)) throw Error('Rescale the measurements before averaging.')
  return mean
}

/** A repeated location contributes its mean at the site and its full multiplicity elsewhere. */
function idwSites(points: Sample[]) {
  const groups = new Map<string, { x: number; y: number; values: number[] }>()
  for (const { x, y, value } of points) {
    const key = `${x},${y}`
    const group = groups.get(key) ?? { x, y, values: [] }
    group.values.push(value)
    groups.set(key, group)
  }
  return Array.from(groups.values(), ({ x, y, values }) => ({ x, y, value: average(values), count: values.length }))
}

/**
 * Evaluate at square pixel centres in projected metres. Accumulate only the
 * bounding square of each kernel. The extent includes the full support of
 * the outer sites. A zero density and an unsupported estimate are different.
 */
export function surface(points: Sample[], bounds: Bounds, radius: number, method: 'kde' | 'idw'): Surface {
  checkDistance(radius)
  if (!points.length) throw Error('A surface needs at least one numeric observation.')
  const [w, s, e, n] = bounds
  const span = Math.max(e - w, n - s) + 2 * radius
  // Budget includes rounding at both edges of a kernel. Keep at least 5 cells per radius.
  const samplesAcross = Math.floor(Math.sqrt(MAX_VISITS / points.length)) - 2
  const cellSize = Math.max(span / 720, (2 * radius) / samplesAcross)
  if (cellSize > radius / 5) throw Error('Increase the radius or narrow the study area to resolve the surface.')
  const width = Math.ceil((e - w + 2 * radius) / cellSize)
  const height = Math.ceil((n - s + 2 * radius) / cellSize)
  const originX = w - radius,
    originY = n + radius
  const cells = new Float64Array(width * height)
  const weights = method === 'idw' ? new Float64Array(width * height) : null
  // The isotropic quartic kernel integrates to one. Output is mass per km².
  const r2 = radius * radius,
    norm = 3_000_000 / (Math.PI * r2)
  for (const p of weights ? idwSites(points) : points) {
    const { x, y, value } = p
    const count = 'count' in p ? p.count : 1
    const col0 = Math.max(0, Math.floor((x - originX - radius) / cellSize))
    const col1 = Math.min(width - 1, Math.floor((x - originX + radius) / cellSize))
    const row0 = Math.max(0, Math.floor((originY - y - radius) / cellSize))
    const row1 = Math.min(height - 1, Math.floor((originY - y + radius) / cellSize))
    for (let row = row0; row <= row1; row++) {
      const dy = originY - (row + 0.5) * cellSize - y
      for (let col = col0; col <= col1; col++) {
        const dx = originX + (col + 0.5) * cellSize - x
        const d2 = dx * dx + dy * dy
        if (d2 > r2) continue
        const i = row * width + col
        if (!weights) cells[i] += norm * value * (1 - d2 / r2) ** 2
        else if (d2 === 0) {
          // An exact observation supersedes all finite weights.
          cells[i] = value
          weights[i] = -1
        } else if (weights[i] >= 0) {
          // Online weighted mean preserves a constant field exactly. Dividing
          // rounded sums can manufacture class breaks between identical readings.
          const weight = count / d2
          weights[i] += weight
          cells[i] += (value - cells[i]) * (weight / weights[i])
        }
      }
    }
  }
  const values = Array.from(cells, (value, i) => (weights && !weights[i] ? null : value))
  if (values.some((v) => v !== null && !Number.isFinite(v)))
    throw Error('Surface overflow. Rescale the measurement values.')
  return { width, height, originX, originY, cellSize, values }
}

/** Pointy-top axial grid fixed to the CRS origin. Cube rounding assigns boundary points exactly once. */
export function hexagons(points: Sample[], side: number, inverse: (p: XY) => XY) {
  checkDistance(side)
  const cells = new Map<string, { q: number; r: number; values: number[] }>()
  const root = Math.sqrt(3)
  for (const { x, y, value } of points) {
    const fq = (x / root - y / 3) / side,
      fr = (2 * y) / 3 / side,
      fs = -fq - fr
    let q = Math.round(fq),
      r = Math.round(fr)
    const s = Math.round(fs),
      dq = Math.abs(q - fq),
      dr = Math.abs(r - fr),
      ds = Math.abs(s - fs)
    if (dq > dr && dq > ds) q = -r - s
    else if (dr > ds) r = -q - s
    const key = `${q},${r}`
    const cell = cells.get(key) ?? { q, r, values: [] }
    cell.values.push(value)
    cells.set(key, cell)
  }
  if (cells.size > 15000) throw Error('Choose a larger hexagon size or filter the observations.')
  return Array.from(cells.values(), ({ q, r, values }): GeoJSON.Feature<GeoJSON.Polygon> => {
    const x = side * root * (q + r / 2),
      y = side * 1.5 * r
    const ring = Array.from({ length: 6 }, (_, i) => {
      const a = ((i + 0.5) * Math.PI) / 3
      return inverse([x + side * Math.cos(a), y + side * Math.sin(a)])
    })
    ring.push(ring[0])
    return {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [ring] },
      properties: { q, r, count: values.length, mean: average(values) },
    }
  })
}

/**
 * Getis–Ord Gi* normal approximation. Binary fixed-distance weights include
 * the focal observation. Compute the numerator with centred values to avoid
 * subtracting two large, nearly equal totals. Isolated or global windows
 * supply no local comparison, so they have no score.
 */
export function giStar(points: Sample[], radius: number) {
  checkDistance(radius)
  const n = points.length
  if (n < 3) throw Error('Gi* needs at least three observations with numeric values.')
  // Gi* is invariant to offsets and positive rescaling. Do both before summing
  // to retain small variations around a large baseline and avoid squaring it.
  let lo = Infinity,
    hi = -Infinity
  for (const { value } of points) {
    lo = Math.min(lo, value)
    hi = Math.max(hi, value)
  }
  const origin = lo / 2 + hi / 2
  const scale = Math.max(hi - origin, origin - lo)
  if (lo === hi || !Number.isFinite(scale)) throw Error('Gi* needs variation in the measured values.')
  const scaled = points.map((p) => ({ ...p, value: (p.value - origin) / scale }))
  const mean = fsum(scaled, (p) => p.value) / n
  const sd = Math.sqrt(fsum(scaled, (p) => (p.value - mean) ** 2) / n)
  const buckets = new Map<string, Sample[]>()
  const bin = (pos: number) => Math.floor(pos / radius)
  for (const p of scaled) {
    const key = `${bin(p.x)},${bin(p.y)}`
    const bucket = buckets.get(key) ?? []
    bucket.push(p)
    buckets.set(key, bucket)
  }
  let visits = 0
  return points.map(({ x, y, index }) => {
    let count = 0,
      sum = 0
    const bx = bin(x),
      by = bin(y)
    if (!Number.isSafeInteger(bx) || !Number.isSafeInteger(by)) throw Error('Check Gi* coordinates and distance.')
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const bucket = buckets.get(`${bx + i},${by + j}`)
        if (!bucket) continue
        visits += bucket.length
        if (visits > MAX_VISITS) throw Error('Choose a smaller Gi* distance or filter the observations.')
        for (const p of bucket) {
          if ((p.x - x) ** 2 + (p.y - y) ** 2 > radius ** 2) continue
          count++
          sum += p.value - mean
        }
      }
    }
    const z = count <= 1 || count === n ? null : sum / (sd * Math.sqrt((count * (n - count)) / (n - 1)))
    return { index, neighbors: count - 1, z }
  })
}
