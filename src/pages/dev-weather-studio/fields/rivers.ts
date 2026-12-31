import type { ForecastGrid } from '../forecast/types'

type Position = [lng: number, lat: number]
export type RiverCandidate = {
  /** Qualifying sample near the area centroid, never in a hole or on the crop edge. */
  label: Position
  /** Other label placements must also use this component's supported grid nodes. */
  anchors?: Position[]
  /** Maximum forecast IVT in this component, kg m⁻¹ s⁻¹. */
  maximum: number
  /** Great-circle separation of the farthest two qualifying samples. */
  spanKm: number
  /** Ratio of major to minor spatial spread in a local metric plane. */
  aspect: number
  /** Closed rings, including holes. Use the even-odd rule for fills. */
  outline: Position[][]
  touchesEdge: boolean
  touchesMissing: boolean
}

const radians = Math.PI / 180
const radiusKm = 6371.0088
const threshold = 250
const minimumSpan = 2000
const minimumAspect = 2
export const RIVER_LIMITS = { threshold, minimumSpan, minimumAspect } as const

// North, east, south, west. No wrap or diagonal joins across narrow gaps.
function neighbours(i: number, width: number, size: number) {
  return [
    i >= width ? i - width : -1,
    i % width < width - 1 ? i + 1 : -1,
    i + width < size ? i + width : -1,
    i % width ? i - 1 : -1,
  ]
}

// Across a regional grid spanning ≤180° longitude, the greatest distance
// for any pair of rows occurs at opposite longitude extremes. This keeps
// the pair search small even when a whole storm exceeds the threshold.
function span(rows: Map<number, { left: number; right: number }>, grid: ForecastGrid, dx: number, dy: number) {
  let greatest = 0
  for (const [y, a] of rows) {
    const lat = (grid.north - y * dy) * radians
    for (const [z, b] of rows) {
      if (z < y) continue
      const other = (grid.north - z * dy) * radians
      const delta = Math.max(a.right - b.left, b.right - a.left) * dx * radians
      const h = Math.sin((lat - other) / 2) ** 2 + Math.cos(lat) * Math.cos(other) * Math.sin(delta / 2) ** 2
      greatest = Math.max(greatest, h)
    }
  }
  return 2 * radiusKm * Math.asin(Math.sqrt(Math.min(1, greatest)))
}

// Trace exposed cell faces clockwise in row coordinates. On a corner
// shared by two voids, turn left around the void to keep both rings.
function rings(cells: number[], grid: ForecastGrid, mask: Uint8Array, dx: number, dy: number) {
  const stride = grid.width + 1
  const edges = new Map<number, number[]>()
  for (const i of cells) {
    const nw = i + Math.floor(i / grid.width)
    const corners = [nw, nw + 1, nw + stride + 1, nw + stride, nw]
    const adjacent = neighbours(i, grid.width, mask.length)
    for (let side = 0; side < 4; side++) {
      if (mask[adjacent[side]]) continue
      const from = corners[side]
      const to = corners[side + 1]
      const targets = edges.get(from)
      if (targets) targets.push(to)
      else edges.set(from, [to])
    }
  }
  const outline: Position[][] = []
  for (const [start, targets] of edges) {
    while (targets.length) {
      const ring: Position[] = []
      let vertex = start
      let step = 0
      do {
        const x = (vertex % stride) - 0.5
        const y = Math.floor(vertex / stride) - 0.5
        // Half cells along the crop edge stop at the last available sample.
        ring.push([
          Math.min(grid.east, Math.max(grid.west, grid.west + x * dx)),
          Math.max(grid.south, Math.min(grid.north, grid.north - y * dy)),
        ])
        const choices = edges.get(vertex)!
        const left = Math.abs(step) === 1 ? -step * stride : step / stride
        const next = choices.length > 1 && choices[0] === vertex + left ? choices.shift()! : choices.pop()!
        step = next - vertex
        vertex = next
      } while (vertex !== start)
      ring.push(ring[0])
      outline.push(ring)
    }
  }
  return outline
}

/**
 * Educational screen for a single IVT magnitude field on a regional grid.
 * The fixed threshold follows Rutz et al. (2014), doi:10.1175/MWR-D-13-00168.1.
 * The span and elongation limits draw on Guan & Waliser (2015),
 * doi:10.1002/2015JD024257. Our shape proxies differ from their axis method.
 * No vector coherence, seasonal percentile, persistence or official AR rating.
 */
export function atmosphericRivers(grid: ForecastGrid, ivt: Float32Array): RiverCandidate[] {
  const { width, height, west, north, east, south } = grid
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 2 ||
    height < 2 ||
    ivt.length !== width * height ||
    !(east > west && east - west <= 180) ||
    !(north > south && north <= 90 && south >= -90)
  )
    return []
  const dx = (east - west) / (width - 1)
  const dy = (north - south) / (height - 1)
  // 0 = below threshold or unknown, 1 = unvisited, 2 = visited.
  const mask = new Uint8Array(ivt.length)
  for (let i = 0; i < ivt.length; i++) {
    if (ivt[i] >= threshold && Number.isFinite(ivt[i])) mask[i] = 1
  }
  const candidates: RiverCandidate[] = []
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] !== 1) continue
    const cells = [start]
    mask[start] = 2
    let maximum = 0
    let touchesEdge = false
    let touchesMissing = false
    for (const i of cells) {
      maximum = Math.max(maximum, ivt[i])
      for (const j of neighbours(i, width, mask.length)) {
        if (j < 0) touchesEdge = true
        else if (!Number.isFinite(ivt[j])) touchesMissing = true
        else if (mask[j] === 1) {
          mask[j] = 2
          cells.push(j)
        }
      }
    }
    // Even a straight chain of this many grid links cannot span the limit.
    if ((cells.length - 1) * Math.max(dx, dy) * radians * radiusKm <= minimumSpan) continue
    const rows = new Map<number, { left: number; right: number }>()
    let weight = 0,
      sx = 0,
      sy = 0,
      sxx = 0,
      syy = 0,
      sxy = 0
    for (const i of cells) {
      const x = i % width
      const y = Math.floor(i / width)
      const row = rows.get(y)
      if (row) {
        row.left = Math.min(row.left, x)
        row.right = Math.max(row.right, x)
      } else rows.set(y, { left: x, right: x })
      const w = Math.cos((north - y * dy) * radians)
      weight += w
      sx += w * x
      sy += w * y
      sxx += w * x * x
      syy += w * y * y
      sxy += w * x * y
    }
    const spanKm = span(rows, grid, dx, dy)
    if (spanKm <= minimumSpan) continue
    // Area-weighted covariance at the mean latitude. Include each cell's
    // own uniform variance (1/12), so one-row corridors have finite width.
    const cx = sx / weight
    const cy = sy / weight
    const scale = dx * Math.cos((north - cy * dy) * radians)
    const xx = (sxx / weight - cx * cx + 1 / 12) * scale * scale
    const yy = (syy / weight - cy * cy + 1 / 12) * dy * dy
    const xy = (sxy / weight - cx * cy) * scale * dy
    const gap = Math.hypot(xx - yy, 2 * xy)
    const aspect = Math.sqrt((xx + yy + gap) / (xx + yy - gap))
    if (!(aspect > minimumAspect && Number.isFinite(aspect))) continue
    let nearest = Infinity
    let label: Position | undefined
    const anchors: Position[] = []
    for (const i of cells) {
      const x = i % width
      const y = Math.floor(i / width)
      if (!x || !y || x === width - 1 || y === height - 1) continue
      const node: Position = [west + x * dx, north - y * dy]
      anchors.push(node)
      const distance = ((x - cx) * scale) ** 2 + ((y - cy) * dy) ** 2
      if (distance < nearest) {
        nearest = distance
        label = node
      }
    }
    if (label) {
      candidates.push({
        label,
        anchors,
        maximum,
        spanKm,
        aspect,
        touchesEdge,
        touchesMissing,
        outline: rings(cells, grid, mask, dx, dy),
      })
    }
  }
  return candidates.sort((a, b) => b.maximum - a.maximum || b.spanKm - a.spanKm)
}
