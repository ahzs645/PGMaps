/**
 * The open ground of an area, counted on a BC Albers grid. Each layer is one bit of a cell, so a row
 * switched on or off is counted again at once, without another overlay. DOM- and network-free.
 */
import { contours } from 'd3'
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { Shape } from '@/lib/geo/albersOverlay'

/** Finest cell. Wider areas take a coarser one, so a phone can still count them. */
export const CELL_M = 20
const MAX_CELLS = 2_000_000
/** Open ground joined only by a strip narrower than this is listed as separate pieces. PGMaps' own figure. */
export const NECK_M = 100
/** Pieces smaller than this are counted but not listed. */
export const LEAST_PIECE_HA = 10

export interface Grid {
  /** South-west corner in BC Albers, a multiple of the cell. */
  x: number
  y: number
  cell: number
  cols: number
  rows: number
  /** 1 inside the area. Row 0 is the northern edge. */
  inside: Uint8Array
  /** One bit for each layer burned in. */
  layers: Uint32Array
}

type Ring = [number, number][]
const rings = (shape: Shape): Ring[] =>
  (shape.type === 'Polygon' ? shape.coordinates : shape.coordinates.flat()).map((r) =>
    r.map(([lng, lat]) => lngLatToAlbers(lng, lat)),
  )

/** `finest` is the smallest cell, and `rim` the metres kept clear round the outline. */
export function makeGrid(area: readonly Shape[], finest = CELL_M, rim = 0): Grid {
  const all = area.map(rings)
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const ring of all.flat())
    for (const [x, y] of ring) {
      west = Math.min(west, x)
      east = Math.max(east, x)
      south = Math.min(south, y)
      north = Math.max(north, y)
    }
  if (!(east > west && north > south)) throw Error('This area has no outline to measure.')
  west -= rim
  south -= rim
  east += rim
  north += rim
  const coarse = Math.sqrt(((east - west) * (north - south)) / MAX_CELLS)
  const cell = Math.max(finest, Math.ceil(coarse / 5) * 5)
  const x = Math.floor(west / cell) * cell
  const y = Math.floor(south / cell) * cell
  const cols = Math.ceil((east - x) / cell)
  const rows = Math.ceil((north - y) / cell)
  const grid: Grid = {
    x,
    y,
    cell,
    cols,
    rows,
    inside: new Uint8Array(cols * rows),
    layers: new Uint32Array(cols * rows),
  }
  for (const shape of all) fill(grid, shape, (i) => (grid.inside[i] = 1))
  return grid
}

/** Calls `each` for every cell whose centre is in the polygon, holes left out (even-odd). */
function fill({ x, y, cell, cols, rows }: Grid, shape: Ring[], each: (index: number) => void) {
  const crossings: number[][] = []
  let first = rows
  const top = y + rows * cell
  for (const ring of shape)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x1, y1] = ring[j]
      const [x2, y2] = ring[i]
      if (y1 === y2) continue
      // Rows whose centre line lies between the two ends.
      const high = Math.max(y1, y2)
      const low = Math.min(y1, y2)
      const from = Math.max(0, Math.ceil((top - high) / cell - 0.5))
      const to = Math.min(rows - 1, Math.ceil((top - low) / cell - 0.5) - 1)
      for (let row = from; row <= to; row++) {
        const at = top - (row + 0.5) * cell
        ;(crossings[row] ??= []).push(x1 + ((at - y1) / (y2 - y1)) * (x2 - x1))
        first = Math.min(first, row)
      }
    }
  for (let row = first; row < crossings.length; row++) {
    const xs = crossings[row]
    if (!xs) continue
    xs.sort((a, b) => a - b)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil((xs[k] - x) / cell - 0.5))
      const to = Math.min(cols - 1, Math.ceil((xs[k + 1] - x) / cell - 0.5) - 1)
      for (let col = from; col <= to; col++) each(row * cols + col)
    }
  }
}

/** Marks a layer's ground. `bit` is the layer's own place, 0 to 31. */
export function burn(grid: Grid, bit: number, shapes: Iterable<Shape>) {
  const mask = (1 << bit) >>> 0
  for (const shape of shapes) fill(grid, rings(shape), (i) => (grid.layers[i] = (grid.layers[i] | mask) >>> 0))
}
/** Forgets a layer's ground. */
export function unburn(grid: Grid, bit: number) {
  const keep = ~(1 << bit)
  for (let i = 0; i < grid.layers.length; i++) grid.layers[i] &= keep
}

/** Writes `value(shape index)` into the cells of each shape: the stand or class a cell is in. */
export function paint(grid: Grid, into: Uint8Array | Uint32Array, shapes: readonly { shape: Shape; value: number }[]) {
  for (const { shape, value } of shapes) fill(grid, rings(shape), (i) => (into[i] = value))
}

export const cellHa = ({ cell }: Grid) => (cell * cell) / 10_000

/** 1 where the area has ground under none of the layers in `mask`. */
export function openCells(grid: Grid, mask: number): Uint8Array {
  const open = new Uint8Array(grid.inside.length)
  for (let i = 0; i < open.length; i++) open[i] = grid.inside[i] && (grid.layers[i] & mask) === 0 ? 1 : 0
  return open
}
export const hectaresOf = (grid: Grid, cells: Uint8Array) => {
  let n = 0
  for (const c of cells) n += c
  return n * cellHa(grid)
}
/** Hectares of the area one layer covers, whatever else is there. */
export function layerHa(grid: Grid, bit: number) {
  const mask = 1 << bit
  let n = 0
  for (let i = 0; i < grid.layers.length; i++) if (grid.inside[i] && grid.layers[i] & mask) n++
  return n * cellHa(grid)
}

/** Hectares of each class in the open ground. `classes` holds 0 where nothing is known. */
export function classHa(grid: Grid, cells: Uint8Array, classes: Uint8Array, count: number): number[] {
  const ha = Array<number>(count).fill(0)
  for (let i = 0; i < cells.length; i++) if (cells[i]) ha[classes[i]]++
  return ha.map((n) => n * cellHa(grid))
}

/** The outline of the cells `marked` says are in, read only within the box given (first and last column and row). */
export function outlineOf(
  { x, y, cell, cols, rows }: Grid,
  marked: (i: number) => boolean | number,
  [west, north, east, south]: readonly number[] = [0, 0, cols - 1, rows - 1],
): Shape | undefined {
  // One empty cell all round, so the outline closes at the grid's own edge.
  const wide = east - west + 3
  const high = south - north + 3
  const values = new Array<number>(wide * high).fill(0)
  for (let r = north; r <= south; r++)
    for (let c = west; c <= east; c++) if (marked(r * cols + c)) values[(r - north + 1) * wide + c - west + 1] = 1
  const [shape] = contours().size([wide, high]).thresholds([0.5])(values)
  if (!shape?.coordinates.length) return
  return {
    type: 'MultiPolygon',
    coordinates: shape.coordinates.map((polygon) =>
      polygon.map((ring) =>
        ring.map(([px, py]) => albersToLngLat(x + (px + west - 1) * cell, y + (rows - (py + north - 1)) * cell)),
      ),
    ),
  }
}

export interface Piece {
  hectares: number
  /** West, south, east, north. */
  bounds: [number, number, number, number]
  /** Hectares in each class, when classes were given. */
  classes?: number[]
  /** Hectares of each stand, by its place in the list, when stands were given. */
  stands?: Map<number, number>
  /** Whether a grid cell is in this piece. */
  has: (cell: number) => boolean
  /** Its edge, traced when asked for. */
  outline: () => Shape | undefined
}

/**
 * The open ground as separate pieces, largest first. Ground is one piece only where it stays joined
 * through strips at least `NECK_M` wide; the narrow edges go to the piece they touch.
 */
export function pieces(
  grid: Grid,
  open: Uint8Array,
  classes?: { of: Uint8Array; count: number },
  stands?: Uint32Array,
): Piece[] {
  const { cols, rows, cell } = grid
  const reach = Math.max(1, Math.round(NECK_M / 2 / cell))
  // Steps to the nearest closed cell, counted king-wise in two passes.
  const depth = new Uint8Array(open.length)
  const near = (i: number, a: number) => (depth[i] = Math.min(depth[i], a + 1))
  for (let r = 0, i = 0; r < rows; r++)
    for (let c = 0; c < cols; c++, i++) {
      if (!open[i]) continue
      depth[i] = 250
      if (!r || !c || c === cols - 1) depth[i] = 1
      else for (const j of [i - 1, i - cols - 1, i - cols, i - cols + 1]) near(i, depth[j])
    }
  for (let r = rows - 1, i = open.length - 1; r >= 0; r--)
    for (let c = cols - 1; c >= 0; c--, i--) {
      if (!open[i]) continue
      if (r === rows - 1 || !c || c === cols - 1) depth[i] = 1
      else for (const j of [i + 1, i + cols + 1, i + cols, i + cols - 1]) near(i, depth[j])
    }
  const owner = new Int32Array(open.length)
  const found: Piece[] = []
  const queue = new Int32Array(open.length)
  const around = [1, -1, cols, -cols]
  let ends = 0
  /** Spreads the owners already queued through cells `through` allows. */
  const spread = (from: number, through: (i: number) => boolean) => {
    let head = from
    while (head < ends) {
      const i = queue[head++]
      const c = i % cols
      for (const step of around) {
        const j = i + step
        if (j < 0 || j >= open.length || (step === 1 && c === cols - 1) || (step === -1 && c === 0)) continue
        if (!owner[j] && through(j)) {
          owner[j] = owner[i]
          queue[ends++] = j
        }
      }
    }
  }
  let count = 0
  for (let i = 0; i < open.length; i++)
    if (depth[i] > reach && !owner[i]) {
      const from = ends
      owner[i] = ++count
      queue[ends++] = i
      spread(from, (j) => depth[j] > reach)
    }
  // Every core grows out together, so an edge between two of them goes to the nearer.
  spread(0, (j) => open[j] === 1)
  const boxes = Array.from({ length: count }, () => ({
    n: 0,
    box: [cols, rows, -1, -1],
    classes: Array<number>(classes?.count ?? 0).fill(0),
    stands: new Map<number, number>(),
  }))
  for (let i = 0; i < open.length; i++) {
    if (!owner[i]) continue
    const p = boxes[owner[i] - 1]
    const c = i % cols
    const r = (i - c) / cols
    p.n++
    p.box = [Math.min(p.box[0], c), Math.min(p.box[1], r), Math.max(p.box[2], c), Math.max(p.box[3], r)]
    if (classes) p.classes[classes.of[i]]++
    if (stands) p.stands.set(stands[i], (p.stands.get(stands[i]) ?? 0) + 1)
  }
  for (const [at, p] of boxes.entries()) {
    const hectares = p.n * cellHa(grid)
    if (hectares < LEAST_PIECE_HA) continue
    const [w, n, e, s] = p.box
    const has = (i: number) => owner[i] === at + 1
    const [west, south] = albersToLngLat(grid.x + w * cell, grid.y + (rows - s - 1) * cell)
    const [east, north] = albersToLngLat(grid.x + (e + 1) * cell, grid.y + (rows - n) * cell)
    found.push({
      hectares,
      bounds: [west, south, east, north],
      has,
      outline: () => outlineOf(grid, has, p.box),
      ...(classes ? { classes: p.classes.map((v) => v * cellHa(grid)) } : {}),
      ...(stands ? { stands: new Map([...p.stands].map(([k, n]) => [k, n * cellHa(grid)])) } : {}),
    })
  }
  return found.sort((a, b) => b.hectares - a.hectares)
}

export interface Frame {
  cols: number
  rows: number
  /** The grid cell each picture pixel shows, -1 off the grid. */
  cells: Int32Array
  /** North-west, north-east, south-east, south-west, in degrees. */
  corners: [number, number][]
}
const mercatorY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
const latOf = (y: number) => (Math.atan(Math.exp(y)) * 360) / Math.PI - 90
/**
 * The grid as a picture that lies true on a web map. A map stretches a picture between its corners in
 * web Mercator; an Albers grid pinned that way sits up to 60 m off in the middle of a 37 km area.
 */
export function frame(grid: Grid): Frame {
  const { x, y, cell, cols, rows } = grid
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity]
  // The sides bow, so points along them are measured, not only the corners.
  for (let k = 0; k <= 16; k++)
    for (const [cx, cy] of [
      [k / 16, 0],
      [k / 16, 1],
      [0, k / 16],
      [1, k / 16],
    ]) {
      const [lng, lat] = albersToLngLat(x + cx * cols * cell, y + cy * rows * cell)
      west = Math.min(west, lng)
      east = Math.max(east, lng)
      south = Math.min(south, lat)
      north = Math.max(north, lat)
    }
  const [low, high] = [mercatorY(south), mercatorY(north)]
  const cells = new Int32Array(cols * rows).fill(-1)
  for (let r = 0, i = 0; r < rows; r++) {
    const lat = latOf(high - ((r + 0.5) / rows) * (high - low))
    for (let c = 0; c < cols; c++, i++) {
      const [ax, ay] = lngLatToAlbers(west + ((c + 0.5) / cols) * (east - west), lat)
      const col = Math.floor((ax - x) / cell)
      const row = rows - 1 - Math.floor((ay - y) / cell)
      if (col >= 0 && col < cols && row >= 0 && row < rows) cells[i] = row * cols + col
    }
  }
  return {
    cols,
    rows,
    cells,
    corners: [
      [west, north],
      [east, north],
      [east, south],
      [west, south],
    ],
  }
}

/** Percent slope of each cell, NaN where the ground is unknown. */
export function slopes(grid: Grid, elevation: (lng: number, lat: number) => number): Float32Array {
  const { x, y, cell, cols, rows } = grid
  const heights = new Float32Array((cols + 2) * (rows + 2))
  for (let r = -1; r <= rows; r++)
    for (let c = -1; c <= cols; c++) {
      const [lng, lat] = albersToLngLat(x + (c + 0.5) * cell, y + (rows - r - 0.5) * cell)
      heights[(r + 1) * (cols + 2) + c + 1] = elevation(lng, lat)
    }
  const out = new Float32Array(cols * rows)
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const at = (dr: number, dc: number) => heights[(r + 1 + dr) * (cols + 2) + c + 1 + dc]
      const dx = at(-1, 1) + 2 * at(0, 1) + at(1, 1) - at(-1, -1) - 2 * at(0, -1) - at(1, -1)
      const dy = at(-1, -1) + 2 * at(-1, 0) + at(-1, 1) - at(1, -1) - 2 * at(1, 0) - at(1, 1)
      out[r * cols + c] = (100 * Math.hypot(dx, dy)) / (8 * cell)
    }
  return out
}
