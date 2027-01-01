/**
 * The ground of the first-person view: the surveyed surface cut along the edges of the roads, walks and beds, so each
 * piece has one colour and none lies over another. A picture laid on the ground would blur at eye level. No DOM.
 */
import { ShapeUtils, Vector2 } from 'three'
import type { XY } from '../solids'

export type GroundShape = { kind: string; rings: XY[][] }
type Flat = XY[]

/** What the ground is made of, from the top one down, as the map paints them. */
export const groundOrder = [
  'white',
  'yellow',
  'crossing',
  'joint',
  'band',
  'pavers16',
  'pavers-15',
  'pavers0',
  'stone',
  'chips',
  'old',
  'brick',
  'asphalt',
  'plot',
  'walk',
  'plaza',
  'road',
  'parking',
  'gravel',
  'water',
  'bed',
  'track',
  'garden',
  'woods',
  'grass',
]

const side = ([ax, ay]: XY, [bx, by]: XY, [x, y]: XY) => (bx - ax) * (y - ay) - (by - ay) * (x - ax)

/** A flat convex shape in two by a line: what is on its left, then the rest. */
function halves(shape: Flat, a: XY, b: XY): [Flat, Flat] {
  const off = shape.map((p) => side(a, b, p))
  const least = 1e-7 * Math.hypot(b[0] - a[0], b[1] - a[1])
  if (off.every((d) => d >= -least)) return [shape, []]
  if (off.every((d) => d <= least)) return [[], shape]
  const parts: [Flat, Flat] = [[], []]
  shape.forEach((p, i) => {
    const j = (i + 1) % shape.length
    if (off[i] >= 0) parts[0].push(p)
    if (off[i] <= 0) parts[1].push(p)
    if (off[i] * off[j] >= 0) return
    const t = off[i] / (off[i] - off[j])
    const cross: XY = [p[0] + (shape[j][0] - p[0]) * t, p[1] + (shape[j][1] - p[1]) * t]
    parts[0].push(cross)
    parts[1].push(cross)
  })
  return parts
}

type Box = [west: number, east: number, north: number, south: number]
type Piece = { kind: string; rank: number; ring: Flat; box: Box }
/** The edges of the shapes, which part one kind from another. An edge between two triangles of a shape does not. */
type Edge = { a: XY; b: XY; box: Box }
const boxOf = (points: Flat) =>
  [0, 1].flatMap((k) => {
    const values = points.map((p) => p[k])
    return [Math.min(...values), Math.max(...values)]
  }) as Box

/** Metres across a cell of the list of pieces, and across the largest square of ground. */
const LIST = 8
const LARGEST = 16
/** Metres across the smallest square, and half of that is never asked for. */
const SMALLEST = 0.5

/** Each triangle of the shapes, by the cells of a coarse grid that it touches, the top one first. */
function sorted(shapes: readonly GroundShape[]) {
  const cells = new Map<number, { pieces: Piece[]; edges: Edge[] }>()
  const within = (box: Box, visit: (cell: { pieces: Piece[]; edges: Edge[] }) => void) => {
    const [x0, x1, y0, y1] = box.map((value) => Math.floor(value / LIST))
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        let cell = cells.get(cellKey(x, y))
        if (!cell) cells.set(cellKey(x, y), (cell = { pieces: [], edges: [] }))
        visit(cell)
      }
  }
  for (const { kind, rings } of shapes) {
    const rank = groundOrder.indexOf(kind)
    if (rank < 0) continue
    const open = rings.map((ring) => ring.slice(0, -1))
    const all = open.flat()
    const [outer, ...holes] = open.map((ring) => ring.map(([x, y]) => new Vector2(x, y)))
    for (const corners of ShapeUtils.triangulateShape(outer, holes)) {
      let ring = corners.map((i) => all[i])
      const turn = side(ring[0], ring[1], ring[2])
      if (Math.abs(turn) < 1e-6) continue
      if (turn < 0) ring = [ring[0], ring[2], ring[1]]
      const piece = { kind, rank, ring, box: boxOf(ring) }
      within(piece.box, ({ pieces }) => pieces.push(piece))
    }
    for (const ring of rings)
      for (let i = 1; i < ring.length; i++) {
        const [a, b] = [ring[i - 1], ring[i]]
        const edge = { a, b, box: boxOf([a, b]) }
        within(edge.box, ({ edges }) => edges.push(edge))
      }
  }
  for (const { pieces } of cells.values()) pieces.sort((a, b) => a.rank - b.rank)
  return cells
}
/** Whether an edge passes through a square, not only along its side. */
function crosses({ a, b, box }: Edge, [x0, x1, z0, z1]: Box) {
  if (box[0] >= x1 || box[1] <= x0 || box[2] >= z1 || box[3] <= z0) return false
  const off = [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ].map((p) => side(a, b, p as XY))
  return off.some((d) => d > 0) && off.some((d) => d < 0)
}
const cellKey = (x: number, y: number) => (x + 32768) * 65536 + y + 32768

export interface GroundInput {
  shapes: readonly GroundShape[]
  /** The height at a place, in the campus's metres. NaN where there is no ground. */
  height: (x: number, z: number) => number
  /** Whether the ground was shaped to a building near a square, so that it can turn within half a metre. */
  shaped: (x: number, z: number, size: number) => boolean
  /** What it covers, in metres. */
  box: [west: number, east: number, north: number, south: number]
  /** The kind of what no shape covers. */
  rest?: string
}

/** How far from the true height a square may be, in metres: where a building shaped the ground, and elsewhere. */
const NEAR = 0.07
const OPEN = 0.25

/**
 * Triangles with the kind of each. Squares are as large as the ground is even, down to half a metre, and each has the
 * corners of the smaller ones beside it, or a gap would open between them.
 */
export function cutGround({ shapes, height, shaped, box, rest = 'grass' }: GroundInput) {
  const cells = sorted(shapes)
  const [west, , north] = box
  const across = Math.floor((box[1] - west) / LARGEST)
  const down = Math.floor((box[3] - north) / LARGEST)
  const row = (across * LARGEST) / SMALLEST + 1
  const known = new Float32Array(row * ((down * LARGEST) / SMALLEST + 1)).fill(Infinity)
  /** The height at a corner of the finest squares, by its place among them. */
  const at = (i: number, j: number) => {
    const own = known[j * row + i]
    return own === Infinity ? (known[j * row + i] = height(west + i * SMALLEST, north + j * SMALLEST)) : own
  }
  const squares: number[] = []
  const corners = new Uint8Array(known.length)
  const even = (i: number, j: number, n: number) => {
    const near = shaped(west + i * SMALLEST, north + j * SMALLEST, n * SMALLEST)
    const most = near ? NEAR : OPEN
    const step = near ? 1 : Math.min(n / 2, 4)
    if (step < 1) return true
    const [a, b, c, d] = [at(i, j), at(i + n, j), at(i, j + n), at(i + n, j + n)]
    for (let v = 0; v <= n; v += step)
      for (let u = 0; u <= n; u += step) {
        const flat = ((n - u) * (n - v) * a + u * (n - v) * b + (n - u) * v * c + u * v * d) / (n * n)
        const off = Math.abs(at(i + u, j + v) - flat)
        if (off > most || Number.isNaN(off)) return false
      }
    return true
  }
  const divide = (i: number, j: number, n: number) => {
    if (n > 1 && !even(i, j, n)) {
      const half = n / 2
      for (const [u, v] of [
        [0, 0],
        [half, 0],
        [0, half],
        [half, half],
      ])
        divide(i + u, j + v, half)
      return
    }
    squares.push(i, j, n)
    corners[j * row + i] = corners[j * row + i + n] = corners[(j + n) * row + i] = corners[(j + n) * row + i + n] = 1
  }
  const largest = LARGEST / SMALLEST
  for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) divide(i * largest, j * largest, largest)

  const positions: number[] = []
  const kinds: string[] = []
  const put = (shape: Flat, kind: string, rise: (p: XY) => number) => {
    for (let k = 1; k + 1 < shape.length; k++) {
      const turn = side(shape[0], shape[k], shape[k + 1])
      if (Math.abs(turn) < 1e-7) continue
      // Seen from above, with z to the south.
      for (const p of turn > 0 ? [shape[0], shape[k + 1], shape[k]] : [shape[0], shape[k], shape[k + 1]])
        positions.push(p[0], rise(p), p[1])
      kinds.push(kind)
    }
  }
  const lay = (a: number[], b: number[], c: number[], own: readonly Piece[], base: string) => {
    if (!Number.isFinite(a[2] + b[2] + c[2])) return
    const [p, q, r] = [a, b, c].map(([x, z]): XY => [x, z])
    const area = side(p, q, r)
    if (Math.abs(area) < 1e-9) return
    // Cut pieces stay in the plane of their triangle, so no edge of one opens.
    const rise = (o: XY) => (side(q, r, o) * a[2] + side(r, p, o) * b[2] + side(p, q, o) * c[2]) / area
    let left: Flat[] = [area > 0 ? [p, q, r] : [p, r, q]]
    for (const { kind, ring } of own) {
      if (!left.length) break
      left = left.flatMap((shape) => {
        const outside: Flat[] = []
        let inside = shape
        for (let k = 0; k < 3; k++) {
          const [near, far] = halves(inside, ring[k], ring[(k + 1) % 3])
          if (far.length > 2) outside.push(far)
          inside = near
          if (inside.length < 3) return [shape]
        }
        put(inside, kind, rise)
        return outside
      })
    }
    for (const shape of left) put(shape, base, rise)
  }
  const corner = (i: number, j: number) => [west + i * SMALLEST, north + j * SMALLEST, at(i, j)]
  for (let s = 0; s < squares.length; s += 3) {
    const [i, j, n] = squares.slice(s, s + 3)
    const [x0, z0] = corner(i, j)
    const [x1, z1] = [x0 + n * SMALLEST, z0 + n * SMALLEST]
    const own = new Set<Piece>()
    let parted = false
    for (let x = Math.floor(x0 / LIST); x <= Math.floor(x1 / LIST); x++)
      for (let z = Math.floor(z0 / LIST); z <= Math.floor(z1 / LIST); z++) {
        const cell = cells.get(cellKey(x, z))
        for (const piece of cell?.pieces ?? []) {
          const [a, b, c, d] = piece.box
          if (a < x1 && b > x0 && c < z1 && d > z0) own.add(piece)
        }
        parted ||= !!cell?.edges.some((edge) => crosses(edge, [x0, x1, z0, z1]))
      }
    let list = own.size > 1 ? [...own].sort((a, b) => a.rank - b.rank) : [...own]
    let base = rest
    if (list.length && !parted) {
      const middle: XY = [(x0 + x1) / 2, (z0 + z1) / 2]
      base = list.find(({ ring }) => ring.every((p, k) => side(p, ring[(k + 1) % 3], middle) >= -1e-6))?.kind ?? rest
      list = []
    }
    const round: number[][] = []
    for (let k = 0; k < n; k++) if (corners[j * row + i + k]) round.push(corner(i + k, j))
    for (let k = 0; k < n; k++) if (corners[(j + k) * row + i + n]) round.push(corner(i + n, j + k))
    for (let k = 0; k < n; k++) if (corners[(j + n) * row + i + n - k]) round.push(corner(i + n - k, j + n))
    for (let k = 0; k < n; k++) if (corners[(j + n - k) * row + i]) round.push(corner(i, j + n - k))
    if (round.length === 4) {
      lay(round[0], round[1], round[2], list, base)
      lay(round[0], round[2], round[3], list, base)
      continue
    }
    const middle =
      n > 1 ? corner(i + n / 2, j + n / 2) : [(x0 + x1) / 2, (z0 + z1) / 2, (at(i, j) + at(i + n, j + n)) / 2]
    round.forEach((p, k) => lay(middle, p, round[(k + 1) % round.length], list, base))
  }
  return { positions: new Float32Array(positions), kinds }
}
