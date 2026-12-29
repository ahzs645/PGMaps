import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import Coordinate from 'jsts/org/locationtech/jts/geom/Coordinate.js'
import IndexedPointInAreaLocator from 'jsts/org/locationtech/jts/algorithm/locate/IndexedPointInAreaLocator.js'
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { MultiPolygon, LineString } from 'geojson'
import { mapGeometry } from '../../forest-patches/analysis'
import type { RasterWindow } from '@/lib/rasterSources/window'
import type { Shape } from '../plan'

export interface Screen {
  geometry: Shape
  gap?: LineString
  threshold: number
  inset: number
  aggregation: 'max' | 'mean'
}
export interface Grid {
  x: number
  y: number
  width: number
  height: number
  canopy: Float32Array
  coverage?: number[][]
}
const reader = new GeoJSONReader(new GeometryFactory())

/**
 * A native 1 m BC Albers window may start partway through a 4 m group.
 * Skip that partial row/column so moving the window never changes groups.
 * The reader includes a 4 m margin. Preserve holes inside the file extent.
 */
export function nativeGrid(r: RasterWindow, origin: number[]): Grid {
  const skip = (n: number) => (4 - (Math.round(n) % 4)) % 4
  const col = skip(r.corner[0] - origin[0]),
    row = skip(origin[1] - r.corner[1])
  const width = 4 * Math.floor((r.width - col) / 4),
    height = 4 * Math.floor((r.height - row) / 4)
  if (width < 4 || height < 4) throw Error('No complete 4 m cells in the tile overlap.')
  const canopy = new Float32Array(width * height)
  for (let i = 0; i < height; i++)
    for (let j = 0; j < width; j++) {
      const value = r.data[(row + i) * r.width + col + j]
      canopy[i * width + j] = value === r.nodata ? NaN : value
    }
  return { x: r.corner[0] + col, y: r.corner[1] - row, width, height, canopy }
}

/** Label 4 m centres by connected 6 m circles. Exact contact counts. */
export function groupSizes(points: number[][]) {
  const index = new Map(points.map(([x, y], i) => [x + ',' + y, i]))
  const sizes: number[] = []
  for (const [key, i] of index) {
    const queue = [i]
    index.delete(key)
    for (const j of queue) {
      const [x, y] = points[j]
      for (let u = -3; u <= 3; u++)
        for (let v = -3; v <= 3; v++) {
          if (u * u + v * v > 9) continue
          const k = x + 4 * u + ',' + (y + 4 * v)
          const next = index.get(k)
          if (next !== undefined) {
            index.delete(k)
            queue.push(next)
          }
        }
    }
    sizes.push(queue.length)
  }
  return sizes.sort((a, b) => b - a)
}

export function screenCanopy({ geometry, threshold, inset, aggregation, gap }: Screen, grid: Grid) {
  const coords = (p: number[]) => lngLatToAlbers(p[0], p[1])
  const shape = gap
    ? BufferOp.bufferOp(reader.read({ type: 'LineString', coordinates: gap.coordinates.map(coords) }), 30)
    : reader.read({
        type: 'MultiPolygon',
        coordinates: (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).map((p) =>
          p.map((r) => r.map(coords)),
        ),
      })
  const core = inset ? BufferOp.bufferOp(shape, -inset, 16) : shape
  if (!core.getArea()) throw Error('The margin excludes the entire area. Reduce the inset.')
  const locator = new IndexedPointInAreaLocator(core)
  const hits: number[][] = []
  let valid = 0,
    missing = 0
  const { width, height, x, y, canopy } = grid
  for (let r = 0; r + 4 <= height; r += 4)
    for (let c = 0; c + 4 <= width; c += 4) {
      const p = new Coordinate(x + c + 2, y - r - 2)
      if (locator.locate(p) !== 0) continue
      let sum = 0,
        max = -Infinity
      for (let v = 0; v < 4; v++)
        for (let u = 0; u < 4; u++) {
          const z = canopy[(r + v) * width + c + u]
          sum += z
          max = Math.max(max, z)
        }
      if (!Number.isFinite(sum)) {
        missing++
        continue
      }
      valid++
      if ((aggregation === 'max' ? max : sum / 16) >= threshold) hits.push([p.x, p.y])
    }
  if (!valid) throw Error('No complete 4 m cells in the observed interior. Check coverage and the margin.')
  const tile = reader.read({
    type: 'Polygon',
    coordinates: [
      grid.coverage ?? [
        [x, y],
        [x + width, y],
        [x + width, y - height],
        [x, y - height],
        [x, y],
      ],
    ],
  })
  const observed = OverlayOp.intersection(core, tile)
  const sizes = groupSizes(hits)
  let groups: MultiPolygon | undefined, bufferedHa: number | undefined
  // Dense stands are reviewable as points. Avoid an unbounded polygon union.
  if (hits.length <= 1500 && !missing) {
    bufferedHa = 0
    if (hits.length) {
      const circles = BufferOp.bufferOp(reader.read({ type: 'MultiPoint', coordinates: hits }), 6, 32)
      const inside = OverlayOp.intersection(circles, observed)
      groups = mapGeometry(inside)
      bufferedHa = inside.getArea() / 10000
    }
  }
  return {
    valid,
    missing,
    selected: hits.length,
    sizes,
    rawHa: (hits.length * 16) / 10000,
    bufferedHa,
    groups,
    core: mapGeometry(core),
    coreHa: core.getArea() / 10000,
    observedHa: observed.getArea() / 10000,
    points: hits.map(([x, y]) => albersToLngLat(x, y)),
  }
}
export type CanopyResult = ReturnType<typeof screenCanopy>
