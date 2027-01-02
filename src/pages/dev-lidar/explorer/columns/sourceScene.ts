import { numericDomain, type ContinuousScale } from '@pgmaps/geo-toolkit/scales'
import type { Range } from '../attributes'
import type { SourceVoxelsData } from './sourceGrid'
import type { HeightBand } from './column'

/** Rendering uses the south-west of the grid as the metric origin. The source affine transform starts at the north-west. */
export function sourceCell(data: SourceVoxelsData, row: number) {
  const {
    grid,
    voxel_size_m: [size],
  } = data.summary
  const id = data.ids[row]
  const plane = grid.width * grid.height
  const x = id % grid.width,
    y = Math.floor((id % plane) / grid.width),
    level = Math.floor(id / plane)
  return {
    id,
    x,
    y,
    level,
    count: data.counts[row],
    east: grid.transform[0] + (x + 0.5) * size,
    north: grid.transform[3] - (y + 0.5) * size,
    bottom: level * size,
    top: (level + 1) * size,
  }
}

const ranges = new WeakMap<SourceVoxelsData, ReturnType<typeof measureRanges>>()
/** Ranges of the whole survey. The layer, its legend and its settings share one measurement. */
export function sourceRanges(data: SourceVoxelsData) {
  let found = ranges.get(data)
  if (!found) ranges.set(data, (found = measureRanges(data)))
  return found
}

function measureRanges(data: SourceVoxelsData) {
  const {
    grid,
    voxel_size_m: [size],
    band_count,
  } = data.summary
  const full = numericDomain(data.counts)!
  const percentile = numericDomain(data.counts, [0.01, 0.95])!
  const central: Range = [numericDomain(data.counts, [0.05, 0.05])![0], percentile[1]]
  const height: Range = [0, (band_count - 1) * size]
  const bounds: [number, number, number, number, number, number] = [
    0,
    0,
    0,
    grid.width * size,
    grid.height * size,
    band_count * size,
  ]
  return { full, percentile, central, height, bounds }
}

export interface SourceFilter {
  counts: Range | null
  /** Inclusive range of band lower edges, measured in metres above the source DTM. */
  starts: Range | null
}

/** One cube per matching observed record. Colour saturation never discards an observation. */
export function sourceGeometry(data: SourceVoxelsData, filter: SourceFilter, scale: ContinuousScale) {
  const {
    grid: { width, height },
    voxel_size_m: [size],
  } = data.summary
  const plane = width * height
  const { counts, ids } = data
  const [lo, hi] = filter.counts ?? [1, Infinity]
  const [low, high] = filter.starts ?? [0, Infinity]
  // Count once before allocating, particularly for single slices through large volumes.
  const firstId = Math.ceil(low / size) * plane
  const endId = (Math.floor(high / size) + 1) * plane
  let n = 0
  for (let i = 0; i < ids.length && ids[i] < endId; i++) {
    if (ids[i] >= firstId && counts[i] >= lo && counts[i] <= hi) n++
  }
  const positions = new Float32Array(n * 3)
  const colors = new Uint8Array(n * 3)
  const indices = new Uint32Array(n)
  let points = 0,
    peak = -1,
    k = 0
  for (let i = 0; i < ids.length && ids[i] < endId; i++) {
    const id = ids[i],
      count = counts[i]
    if (id < firstId || count < lo || count > hi) continue
    positions[k * 3] = ((id % width) + 0.5) * size
    positions[k * 3 + 1] = (height - Math.floor((id % plane) / width) - 0.5) * size
    positions[k * 3 + 2] = (Math.floor(id / plane) + 0.5) * size
    scale.writeRgb(colors, k * 3, count)
    indices[k] = i
    points += count
    if (peak < 0 || count > counts[indices[peak]]) peak = k
    k++
  }
  return { positions, colors, indices, points, peak, voxelSize: size }
}

interface SourceBand extends HeightBand {
  display: number
}

export function sourceColumn(data: SourceVoxelsData, indices: Uint32Array, display: number) {
  const { width, height } = data.summary.grid
  return occupiedColumn(data, data.ids[indices[display]] % (width * height), indices, display)
}

/** Read all source bands by zero-based XY address (north-to-south row * width + column). */
export function sourceColumnAtOffset(data: SourceVoxelsData, offset: number) {
  return occupiedColumn(data, offset)
}

/** Look up a visible address without a dense 3D array. The result is a display index when filtered. */
export function addressIndex(ids: Uint32Array, target: number, indices?: Uint32Array) {
  let low = 0,
    high = (indices ?? ids).length - 1
  while (low <= high) {
    const mid = (low + high) >>> 1
    const id = ids[indices?.[mid] ?? mid]
    if (id === target) return mid
    if (id < target) low = mid + 1
    else high = mid - 1
  }
  return -1
}

/** Search sorted addresses for this XY. Missing addresses have no assigned state. */
function occupiedColumn(data: SourceVoxelsData, offset: number, indices?: Uint32Array, display = -1) {
  const {
    grid: { width, height },
    band_count,
  } = data.summary
  const plane = width * height
  const bands: SourceBand[] = []
  let total = 0,
    peak = 0,
    active = -1
  if (!Number.isInteger(offset) || offset < 0 || offset >= plane) return { bands, total, peak, active }
  for (let level = 0; level < band_count; level++) {
    const target = level * plane + offset
    const index = addressIndex(data.ids, target, indices)
    if (index < 0) continue
    const count = data.counts[indices?.[index] ?? index]
    if (index === display) active = bands.length
    bands.push({ level, count, display: index })
    total += count
    peak = Math.max(peak, count)
  }
  return { bands, total, peak, active }
}
