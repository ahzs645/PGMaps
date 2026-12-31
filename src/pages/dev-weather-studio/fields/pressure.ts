import type { ForecastGrid } from '../forecast'
import { sampleField } from '../forecast/sample'

type Position = [lng: number, lat: number]
export type Isobar = { value: number; points: Position[] }
export type PressureCenter = { value: number; position: Position; kind: 'H' | 'L' }

function position(grid: ForecastGrid, x: number, y: number): Position {
  return [
    grid.west + (x * (grid.east - grid.west)) / (grid.width - 1),
    grid.north - (y * (grid.north - grid.south)) / (grid.height - 1),
  ]
}

// Marching squares on sample locations. Collect intersected cells by level
// first so a global half-degree grid needs just two reusable edge buffers.
// Horizontal edges are odd and vertical edges even, counted from one so
// zero means no neighbour. Shared edges join adjacent segments exactly.
export function pressureContours(grid: ForecastGrid, pressure: Float32Array, interval: number): Isobar[] {
  if (!Number.isFinite(interval) || interval < 1) return []
  const { width, height } = grid
  const levels = new Map<number, number[]>()
  for (let row = 0; row < height - 1; row++) {
    for (let col = 0; col < width - 1; col++) {
      const i = row * width + col
      const a = pressure[i],
        b = pressure[i + 1],
        c = pressure[i + width + 1],
        d = pressure[i + width]
      const min = Math.min(a, b, c, d),
        max = Math.max(a, b, c, d)
      // Bound work if a feed sends a fill sentinel or Pa instead of hPa.
      if (!(min > 0 && max < 2000 && min < max)) continue
      for (let value = (Math.floor(min / interval) + 1) * interval; value <= max; value += interval) {
        const cells = levels.get(value)
        if (cells) cells.push(i)
        else levels.set(value, [i])
      }
    }
  }
  if (!levels.size) return []
  const first = new Uint32Array(2 * width * height + 1)
  const second = new Uint32Array(first.length)
  const edges: number[] = []
  function neighbor(edge: number, adjacent: number) {
    if (first[edge]) second[edge] = adjacent
    else {
      first[edge] = adjacent
      edges.push(edge)
    }
  }
  function segment(a: number, b: number) {
    neighbor(a, b)
    neighbor(b, a)
  }
  const lines: Isobar[] = []

  function trace(start: number, value: number) {
    let previous = 0
    let edge = start
    const points: Position[] = []
    while (edge) {
      const i = (edge - 1) >>> 1
      const horizontal = (edge & 1) === 1
      const f = (value - pressure[i]) / (pressure[i + (horizontal ? 1 : width)] - pressure[i])
      const point = position(grid, (i % width) + (horizontal ? f : 0), Math.floor(i / width) + (horizontal ? 0 : f))
      const last = points[points.length - 1]
      if (!last || last[0] !== point[0] || last[1] !== point[1]) points.push(point)
      const next = first[edge] === previous ? second[edge] : first[edge]
      // Clear visited edges as we walk, ready for the next pressure level.
      first[edge] = second[edge] = 0
      previous = edge
      edge = next
      if (edge === start) {
        if (points.length > 2) points.push(points[0])
        break
      }
    }
    if (points.length > 1) lines.push({ value, points })
  }
  const hits = new Uint32Array(4)
  for (const [value, cells] of levels) {
    edges.length = 0
    for (const i of cells) {
      const a = pressure[i],
        b = pressure[i + 1],
        c = pressure[i + width + 1],
        d = pressure[i + width]
      let n = 0
      if (a < value !== b < value) hits[n++] = 2 * i + 1
      if (b < value !== c < value) hits[n++] = 2 * (i + 1) + 2
      if (d < value !== c < value) hits[n++] = 2 * (i + width) + 1
      if (a < value !== d < value) hits[n++] = 2 * i + 2
      // Resolve saddles according to the bilinear interpolant.
      if (n === 4 && (a - value) * (c - value) < (b - value) * (d - value)) {
        segment(hits[0], hits[3])
        segment(hits[1], hits[2])
      } else {
        segment(hits[0], hits[1])
        if (n === 4) segment(hits[2], hits[3])
      }
    }
    // Start open lines on data or mask boundaries and then walk closed loops.
    for (const edge of edges) if (first[edge] && !second[edge]) trace(edge, value)
    for (const edge of edges) if (first[edge]) trace(edge, value)
  }
  return lines
}

// On the 9 × 7 live grid a single cell can span hundreds of screen pixels.
// Follow the same bilinear pressure surface as the probe inside these cells.
// Keep the source nodes exactly aligned and detect centres on the source only.
export function displayContours(grid: ForecastGrid, pressure: Float32Array, interval: number): Isobar[] {
  if (grid.width < 2 || grid.height < 2) return []
  const subdivide = (n: number, min: number) => (n - 1) * Math.ceil(min / (n - 1)) + 1
  const width = subdivide(grid.width, 64)
  const height = subdivide(grid.height, 48)
  if (grid.width === width && grid.height === height) return pressureContours(grid, pressure, interval)
  const display = { ...grid, width, height }
  const samples = new Float32Array(width * height)
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const [lng, lat] = position(display, col, row)
      samples[row * width + col] = sampleField(grid, pressure, Math.min(lng, grid.east), Math.max(lat, grid.south))
    }
  }
  return pressureContours(display, samples, interval)
}

// A local peak or trough must be surrounded by a closed 2 hPa change.
// Flood out toward the 2 hPa rim. Reject a region that leaks off the grid,
// encounters missing pressure or includes a stronger extremum. Use the first
// sample in a flat core so the label is stable across contour intervals.
export function pressureCenters(grid: ForecastGrid, pressure: Float32Array): PressureCenter[] {
  const { width, height } = grid
  const directions = [-1, 1, -width, width, -width - 1, -width + 1, width - 1, width + 1]
  const visited = new Uint32Array(width * height)
  let search = 0
  const closed = (origin: number, sign: number) => {
    const value = pressure[origin]
    const queue = [origin]
    visited[origin] = ++search
    while (queue.length) {
      const i = queue.pop()!
      const x = i % width
      if (!x || x === width - 1 || i < width || i >= width * (height - 1)) return false
      for (const delta of directions) {
        const j = i + delta
        if (visited[j] === search) continue
        const change = sign * (pressure[j] - value)
        if (!(pressure[j] > 0 && pressure[j] < 2000) || change < 0 || (change === 0 && j < origin)) return false
        visited[j] = search
        if (change < 2) queue.push(j)
      }
    }
    return true
  }

  const centers: PressureCenter[] = []
  for (let row = 1; row < height - 1; row++) {
    for (let col = 1; col < width - 1; col++) {
      const i = row * width + col
      const value = pressure[i]
      if (!(value > 0 && value < 2000)) continue
      if ((pressure[i - 1] - value) * (pressure[i + 1] - value) < 0) continue
      for (const sign of [-1, 1]) {
        if (!directions.every((offset) => sign * (pressure[i + offset] - value) >= 0)) continue
        if (closed(i, sign)) centers.push({ value, position: position(grid, col, row), kind: sign === 1 ? 'L' : 'H' })
      }
    }
  }
  return centers.sort((a, b) => Math.abs(b.value - 1013.25) - Math.abs(a.value - 1013.25))
}
