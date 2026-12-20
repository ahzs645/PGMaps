/**
 * Burning lines and polygons onto a grid, as GDAL does for terra::rasterize (its documented
 * behaviour; terra is GPL and was not read): lines by an integer Bresenham walk, polygons by cell
 * centres and the even-odd rule, buffers by distance to the segments. Split from `grid.ts`, which
 * re-exports it. DOM and network free.
 */
import type { GridShape } from './grid'

/** A point in grid coordinates: columns and rows from the grid's top-left corner (not cell centres). */
export type GridPoint = [number, number]

/**
 * The cells a line passes along, as GDAL burns a line when not every touched cell is wanted
 * (terra::rasterize, `touches = FALSE`): an integer Bresenham walk from the cell holding each
 * vertex to the cell holding the next, both ends included.
 */
export function burnLine(
  line: GridPoint[],
  { width, height }: Pick<GridShape, 'width' | 'height'>,
  burn: (i: number) => void,
) {
  const mark = (c: number, r: number) => {
    if (c >= 0 && r >= 0 && c < width && r < height) burn(r * width + c)
  }
  for (let k = 0; k + 1 < line.length; k++) {
    let x = Math.floor(line[k][0]),
      y = Math.floor(line[k][1])
    const x1 = Math.floor(line[k + 1][0]),
      y1 = Math.floor(line[k + 1][1])
    let dx = Math.abs(x1 - x),
      dy = Math.abs(y1 - y)
    const sx = x > x1 ? -1 : 1,
      sy = y > y1 ? -1 : 1
    if (dx >= dy) {
      const xError = dy << 1,
        yError = xError - (dx << 1)
      let error = xError - dx
      for (; dx >= 0; dx--) {
        mark(x, y)
        x += sx
        if (error > 0) {
          y += sy
          error += yError
        } else error += xError
      }
    } else {
      const yError = dx << 1,
        xError = yError - (dy << 1)
      let error = yError - dy
      for (; dy >= 0; dy--) {
        mark(x, y)
        y += sy
        if (error > 0) {
          x += sx
          error += xError
        } else error += yError
      }
    }
  }
}

/**
 * A polygon's rows of cell centres inside it (even-odd, so holes are left out): `spans(row)` gives
 * [first, last] column pairs, unclipped. Edges are indexed by the rows they cross, so a polygon of
 * many thousand vertices costs only its crossings per row.
 */
export function polygonScanner(rings: GridPoint[][]) {
  let minY = Infinity,
    maxY = -Infinity
  for (const ring of rings)
    for (const [, y] of ring) {
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
    }
  const firstRow = Math.floor(minY - 0.5)
  const rowCount = Math.max(0, Math.ceil(maxY - 0.5) - firstRow + 1)
  const byRow: number[][] = Array.from({ length: rowCount }, () => [])
  const edges: [number, number, number, number][] = []
  for (const ring of rings)
    for (let k = 0; k < ring.length; k++) {
      const [ax, ay] = ring[k]
      const [bx, by] = ring[(k + 1) % ring.length]
      if (ay === by) continue
      const e = edges.push([ax, ay, bx, by]) - 1
      const lo = Math.max(0, Math.floor(Math.min(ay, by) - 0.5) - firstRow),
        hi = Math.min(rowCount - 1, Math.ceil(Math.max(ay, by) - 0.5) - firstRow)
      for (let r = lo; r <= hi; r++) byRow[r].push(e)
    }
  const xs: number[] = []
  return {
    firstRow,
    lastRow: firstRow + rowCount - 1,
    spans(row: number): [number, number][] {
      const list = byRow[row - firstRow]
      if (!list) return []
      const y = row + 0.5
      xs.length = 0
      for (const e of list) {
        const [ax, ay, bx, by] = edges[e]
        if (ay <= y !== by <= y) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay))
      }
      xs.sort((a, b) => a - b)
      const out: [number, number][] = []
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.ceil(xs[k] - 0.5),
          c1 = Math.floor(xs[k + 1] - 0.5)
        if (c1 >= c0) out.push([c0, c1])
      }
      return out
    },
  }
}

/** The cells whose centres lie inside a polygon's rings (even-odd, so holes are left out). */
export function burnPolygon(
  rings: GridPoint[][],
  { width, height }: Pick<GridShape, 'width' | 'height'>,
  burn: (i: number) => void,
) {
  const scanner = polygonScanner(rings)
  for (let r = Math.max(0, scanner.firstRow); r <= Math.min(height - 1, scanner.lastRow); r++)
    for (const [a, b] of scanner.spans(r))
      for (let c = Math.max(0, a); c <= Math.min(width - 1, b); c++) burn(r * width + c)
}

/** The cells whose centres lie within `halfWidth` cells of a line (a round-capped buffer). */
export function burnLineBuffer(
  line: GridPoint[],
  halfWidth: number,
  { width, height }: Pick<GridShape, 'width' | 'height'>,
  burn: (i: number) => void,
) {
  const h2 = halfWidth * halfWidth
  for (let k = 0; k + 1 < line.length; k++) {
    const [ax, ay] = line[k]
    const [bx, by] = line[k + 1]
    const c0 = Math.max(0, Math.floor(Math.min(ax, bx) - halfWidth)),
      c1 = Math.min(width - 1, Math.ceil(Math.max(ax, bx) + halfWidth))
    const r0 = Math.max(0, Math.floor(Math.min(ay, by) - halfWidth)),
      r1 = Math.min(height - 1, Math.ceil(Math.max(ay, by) + halfWidth))
    const dx = bx - ax,
      dy = by - ay
    const len2 = dx * dx + dy * dy
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const px = c + 0.5,
          py = r + 0.5
        const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
        const ex = ax + t * dx - px,
          ey = ay + t * dy - py
        if (ex * ex + ey * ey <= h2) burn(r * width + c)
      }
  }
}
