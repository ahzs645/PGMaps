import type { Filters } from '../sceneData'
import type { Cloud } from '../cloud'
import { TILE_SIZE_M } from '../tileMetrics'

export type Band = NonNullable<Filters['section']>
export type Grip = 'low' | 'high' | 'move'
export type View = 'plan' | Band['axis']

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
export function bandLimits({ center, width }: Band, size: number) {
  return [Math.max(0, center - width / 2), Math.min(size, center + width / 2)] as const
}

/** Low and high are in local metres. North increases upwards on the plan. */
export function bandPosition(axis: Band['axis'], x: number, y: number, size: number) {
  return (axis === 'x' ? x : 1 - y) * size
}

export function adjustBand(band: Band, grip: Grip, value: number, size: number): Band {
  if (grip === 'move') return { ...band, center: clamp(Math.round(value * 4) / 4, 0, size) }
  const [lo, hi] = bandLimits(band, size)
  // Anchor the opposite edge of the visible strip, even when clipped by the plot.
  const fixed = grip === 'low' ? hi : lo
  const sign = grip === 'low' ? -1 : 1
  const available = grip === 'low' ? fixed : size - fixed
  const width = clamp(Math.round(sign * (value - fixed) * 2) / 2, 0.5, available)
  return { axis: band.axis, center: clamp(fixed + (sign * width) / 2, 0, size), width }
}

/** Keep survey coordinates when zooming to a separately loaded detail tile. */
export function sectionFrame(cloud: Pick<Cloud, 'size' | 'origin' | 'tiles' | 'detailTile'>, band: Band) {
  const tile = cloud.detailTile && cloud.tiles?.find((pair) => pair.fm.tile_id === cloud.detailTile)?.fm
  if (tile && band.width <= TILE_SIZE_M) {
    const east = Math.round(tile.tile_xmin - cloud.origin[0])
    const north = Math.round(tile.tile_ymin - cloud.origin[1])
    const offset = band.axis === 'x' ? east : north
    if (band.center >= offset && band.center <= offset + TILE_SIZE_M) return { east, north, offset, size: TILE_SIZE_M }
  }
  return { east: 0, north: 0, offset: 0, size: cloud.size }
}

export function projection(
  view: View,
  size: number,
  range: readonly [number, number],
  width: number,
  height: number,
  east = 0,
  north = 0,
  equal = false,
) {
  // The section axis is its normal. A band at fixed easting runs south to north.
  const plan = view === 'plan'
  const start = view === 'x' ? north : east
  const min = plan ? north : Math.floor(Math.min(0, range[0]) - 0.25)
  const max = plan ? north + size : Math.ceil(Math.max(0, range[1]) + 0.25)
  if (equal) {
    const scale = Math.min(width / size, height / (max - min))
    width = size * scale
    height = (max - min) * scale
  }
  return {
    width,
    height,
    size,
    start,
    min,
    max,
    plan,
    column: view === 'x' ? 1 : 0,
    vertical: plan ? 1 : 2,
    sx: width / size,
    sy: height / (max - min),
  }
}

export type Projection = ReturnType<typeof projection>

export function projectedPoint(p: Projection, xyz: Float32Array, row: number) {
  return {
    x: (xyz[row * 3 + p.column] - p.start) * p.sx,
    y: (p.max - xyz[row * 3 + p.vertical]) * p.sy,
  }
}

/**
 * One source row per occupied display pixel. The map favours upper returns
 * where crowns overlap. A separate layer for matches keeps muted rows behind
 * them and out of hit testing. The raster never enters a count or statistic.
 */
export function indexReturns(p: Projection, xyz: Float32Array, rows: Uint32Array | null, ratio: number) {
  const width = Math.max(1, Math.round(p.width * ratio))
  const height = Math.max(1, Math.round(p.height * ratio))
  const data = new Int32Array(width * height).fill(-1)
  const diameter = Math.max(1, Math.round((p.plan ? 1.55 : 2) * ratio))
  const n = rows?.length ?? xyz.length / 3
  for (let i = 0; i < n; i++) {
    const row = rows ? rows[i] : i
    const k = row * 3
    const left = Math.round((xyz[k + p.column] - p.start) * p.sx * ratio - diameter / 2)
    const top = Math.round((p.max - xyz[k + p.vertical]) * p.sy * ratio - diameter / 2)
    const right = Math.min(width, left + diameter)
    const bottom = Math.min(height, top + diameter)
    for (let y = Math.max(0, top); y < bottom; y++) {
      for (let x = Math.max(0, left); x < right; x++) {
        const cell = y * width + x
        const previous = data[cell]
        if (!p.plan || previous < 0 || xyz[previous * 3 + 2] < xyz[k + 2]) data[cell] = row
      }
    }
  }
  return { data, width, height, ratio }
}

export function pickReturn(index: ReturnType<typeof indexReturns>, x: number, y: number, radius = 9) {
  const { data, width, height, ratio } = index
  const px = x * ratio,
    py = y * ratio,
    r = radius * ratio
  let best = r * r,
    row: number | null = null
  for (let j = Math.max(0, Math.floor(py - r)); j < Math.min(height, py + r); j++) {
    for (let i = Math.max(0, Math.floor(px - r)); i < Math.min(width, px + r); i++) {
      const candidate = data[j * width + i]
      if (candidate < 0) continue
      const d = (i + 0.5 - px) ** 2 + (j + 0.5 - py) ** 2
      if (d < best) {
        best = d
        row = candidate
      }
    }
  }
  return row
}
