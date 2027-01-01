/**
 * How much of an area a set of footprints covers, counted on a grid of square cells in BC Albers.
 * PGMaps' own arithmetic for `coverageBy` and `selectMinimal` (`selection.ts`).
 *
 * Exact polygon unions (polygon-clipping) threw on real frames: a roll's overlapping rectangles share
 * nearly collinear edges, and 6 of the 22 years over a sample block failed with "Unable to find
 * segment … in SweepLine tree" or "Unable to complete output ring". The grid cannot fail that way.
 *
 * The grid spans the area's bounding box with the smallest cell (at least `minCellM`) that keeps the
 * area under `maxCells` cells, and its box under `BOX_CELLS` times that: 1 m cells up to 1 km², 4 m
 * over a 4 × 4 km square, 10 m over 100 km² (a Uint8Array of the box's cells, twice). A
 * cell counts, whole, when its centre is inside the area and inside a footprint. Only cells that an
 * edge crosses can be miscounted, so the covered area is off by at most the length of the edges
 * inside the area (the area's own boundary and the footprints' sides) × cell × √2
 * (`gridErrorBoundM2`). Along a straight edge the misses on either side cancel, so the real error is
 * far smaller: within 0.1% of the area on the tests' synthetic cases.
 *
 * DOM- and network-free.
 */
import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { XY } from './footprint'

export interface CoverageGridOptions {
  /** About the most cells inside the area; a bigger area gets bigger cells. Default 1,000,000. */
  maxCells?: number
  /** The smallest cell side, metres. Default 1. */
  minCellM?: number
}

export const MAX_CELLS = 1_000_000
export const MIN_CELL_M = 1
/** The grid's bounding box may hold this many times `maxCells` (a long, thin area's box is mostly outside it). */
export const BOX_CELLS = 16

export interface AreaGrid {
  cellM: number
  cols: number
  rows: number
  /** South-west corner of the grid, BC Albers. */
  x0: number
  y0: number
  /** 1 where the cell's centre is inside the area. */
  inArea: Uint8Array
  areaCells: number
  /** Length of the area's rings, metres. */
  perimeterM: number
}

type Ring = XY[]

/** The polygons of a WGS84 Polygon or MultiPolygon in BC Albers, each its outer ring and holes. */
export function areaRings(shape: GeoJSON.Polygon | GeoJSON.MultiPolygon): Ring[][] {
  const polys = shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates
  return polys.map((p) => p.map((ring) => ring.map(([x, y]) => lngLatToAlbers(x, y))))
}

const ringArea = (r: Ring) => {
  let a = 0
  for (let i = 0, n = r.length; i < n; i++) {
    const [x1, y1] = r[i]
    const [x2, y2] = r[(i + 1) % n]
    a += x1 * y2 - x2 * y1
  }
  return Math.abs(a) / 2
}
const ringLength = (r: Ring) => r.reduce((s, p, i) => s + Math.hypot(...sub(r[(i + 1) % r.length], p)), 0)
const sub = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]]

/**
 * The cells whose centre is inside the rings (even–odd: an outer ring less its holes), as half-open
 * runs of cell indices `[start, end, start, end, …]`, row by row from the south.
 */
export function cellRuns(grid: Pick<AreaGrid, 'cellM' | 'cols' | 'rows' | 'x0' | 'y0'>, rings: Ring[]): number[] {
  const { cellM: c, cols, rows, x0, y0 } = grid
  let minY = Infinity
  let maxY = -Infinity
  for (const r of rings)
    for (const p of r) {
      minY = Math.min(minY, p[1])
      maxY = Math.max(maxY, p[1])
    }
  const runs: number[] = []
  if (!(maxY > minY)) return runs
  const rowFrom = Math.max(0, Math.ceil((minY - y0) / c - 0.5))
  const rowTo = Math.min(rows, Math.ceil((maxY - y0) / c - 0.5))
  const xs: number[] = []
  for (let row = rowFrom; row < rowTo; row++) {
    const yc = y0 + (row + 0.5) * c
    xs.length = 0
    for (const r of rings)
      for (let i = 0, n = r.length; i < n; i++) {
        const a = r[i]
        const b = r[(i + 1) % n]
        if (a[1] <= yc !== b[1] <= yc) xs.push(a[0] + ((yc - a[1]) * (b[0] - a[0])) / (b[1] - a[1]))
      }
    xs.sort((p, q) => p - q)
    for (let j = 0; j + 1 < xs.length; j += 2) {
      const from = Math.max(0, Math.ceil((xs[j] - x0) / c - 0.5))
      const to = Math.min(cols, Math.ceil((xs[j + 1] - x0) / c - 0.5))
      if (to > from) runs.push(row * cols + from, row * cols + to)
    }
  }
  return runs
}

/** The grid over an area, and which of its cells are inside it (any part; overlapping parts count once). */
export function areaGrid(
  shape: GeoJSON.Polygon | GeoJSON.MultiPolygon,
  { maxCells = MAX_CELLS, minCellM = MIN_CELL_M }: CoverageGridOptions = {},
): AreaGrid {
  const polys = areaRings(shape).filter((p) => p.length && p[0].length >= 3)
  const pts = polys.flatMap((p) => p[0])
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  const [x0, y0] = pts.length ? [Math.min(...xs), Math.min(...ys)] : [0, 0]
  const w = pts.length ? Math.max(...xs) - x0 : 0
  const h = pts.length ? Math.max(...ys) - y0 : 0
  const areaM2 = polys.reduce((sum, p) => sum + p.reduce((t, r, i) => t + (i ? -1 : 1) * ringArea(r), 0), 0)
  const cellM = Math.max(minCellM, Math.sqrt(areaM2 / maxCells), Math.sqrt((w * h) / (BOX_CELLS * maxCells)))
  const cols = Math.ceil(w / cellM)
  const rows = Math.ceil(h / cellM)
  const grid = { cellM, cols, rows, x0, y0 }
  const inArea = new Uint8Array(cols * rows)
  for (const poly of polys) {
    const runs = cellRuns(grid, poly)
    for (let j = 0; j < runs.length; j += 2) inArea.fill(1, runs[j], runs[j + 1])
  }
  const areaCells = inArea.reduce((s, v) => s + v, 0)
  const perimeterM = polys.reduce((s, p) => s + p.reduce((t, r) => t + ringLength(r), 0), 0)
  return { ...grid, inArea, areaCells, perimeterM }
}

/** Cells of `open` (1 = inside the area, not yet covered) within the runs. */
export function countOpen(open: Uint8Array, runs: readonly number[]): number {
  let n = 0
  for (let j = 0; j < runs.length; j += 2) for (let k = runs[j]; k < runs[j + 1]; k++) n += open[k]
  return n
}

/** Closes the open cells within the runs; returns how many it closed. */
export function cover(open: Uint8Array, runs: readonly number[]): number {
  let n = 0
  for (let j = 0; j < runs.length; j += 2)
    for (let k = runs[j]; k < runs[j + 1]; k++) {
      n += open[k]
      open[k] = 0
    }
  return n
}

/**
 * The most the grid's covered area can be off, m²: only a cell an edge crosses can be miscounted,
 * and a straight edge of length L crosses at most L × √2 / cell + 2 cells. `edgeM` is the total
 * length of the `edges` straight edges inside the area.
 */
export const gridErrorBoundM2 = (grid: Pick<AreaGrid, 'cellM'>, edgeM: number, edges: number) =>
  edgeM * Math.SQRT2 * grid.cellM + 2 * edges * grid.cellM * grid.cellM
