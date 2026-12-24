/**
 * How far it is across an opening at its widest: the diameter of the largest circle that fits inside
 * the boundary, islands left standing included. Its radius is how far the farthest ground is from an
 * edge. Fast enough to follow a corner as it is dragged.
 *
 * Planar metres in and out (BC Albers here). DOM- and network-free.
 */
import type { MultiPolygon, Polygon, Position } from 'geojson'

type Shape = Polygon | MultiPolygon
type Point = [number, number]

export interface OpeningWidth {
  /** The circle's diameter. */
  metres: number
  centre: Point
  /** Where the circle meets the edge, and straight across from it. */
  line: [Point, Point]
  /** Between the two farthest corners of one piece. */
  longest: number
}

/** x1, y1, x2, y2 of every edge of one piece. */
function edgesOf(rings: Position[][]) {
  const edges: number[] = []
  for (const ring of rings)
    for (let i = 1; i < ring.length; i++) edges.push(ring[i - 1][0], ring[i - 1][1], ring[i][0], ring[i][1])
  return Float64Array.from(edges)
}

/** Metres to the nearest edge, below zero outside. */
function depth(x: number, y: number, edges: Float64Array) {
  let nearest = Infinity
  let inside = false
  for (let i = 0; i < edges.length; i += 4) {
    const ax = edges[i],
      ay = edges[i + 1],
      bx = edges[i + 2],
      by = edges[i + 3]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside
    const [px, py] = closest(x, y, ax, ay, bx, by)
    const d = (px - x) ** 2 + (py - y) ** 2
    if (d < nearest) nearest = d
  }
  return (inside ? 1 : -1) * Math.sqrt(nearest)
}
function closest(x: number, y: number, ax: number, ay: number, bx: number, by: number): Point {
  const dx = bx - ax,
    dy = by - ay
  const length = dx * dx + dy * dy
  const t = length ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length)) : 0
  return [ax + t * dx, ay + t * dy]
}

interface Cell {
  x: number
  y: number
  half: number
  depth: number
  /** The deepest any ground in the cell could be. */
  most: number
}

/** The deepest point of one piece: squares are split while one could still hide ground deeper by `within` metres. */
function deepest(edges: Float64Array, within: number) {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < edges.length; i += 4) {
    west = Math.min(west, edges[i])
    east = Math.max(east, edges[i])
    south = Math.min(south, edges[i + 1])
    north = Math.max(north, edges[i + 1])
  }
  const cell = (x: number, y: number, half: number): Cell => {
    const d = depth(x, y, edges)
    return { x, y, half, depth: d, most: d + half * Math.SQRT2 }
  }
  let best = cell((west + east) / 2, (south + north) / 2, 0)
  const size = Math.min(east - west, north - south)
  if (!(size > 0)) return best
  const waiting: Cell[] = []
  const consider = (c: Cell) => {
    if (c.depth > best.depth) best = c
    if (c.most - best.depth > within) waiting.push(c)
  }
  for (let x = west; x < east; x += size)
    for (let y = south; y < north; y += size) consider(cell(x + size / 2, y + size / 2, size / 2))
  while (waiting.length) {
    // Deepest promise first, so most squares are ruled out unsplit.
    let at = 0
    for (let i = 1; i < waiting.length; i++) if (waiting[i].most > waiting[at].most) at = i
    const next = waiting[at]
    waiting[at] = waiting.at(-1)!
    waiting.pop()
    if (next.most - best.depth <= within) continue
    const half = next.half / 2
    for (const dx of [-half, half]) for (const dy of [-half, half]) consider(cell(next.x + dx, next.y + dy, half))
  }
  return best
}

/** The corners that could be farthest apart: the outline pulled tight. */
function hull(ring: Position[]) {
  const points = [...ring].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const turn = (o: Position, a: Position, b: Position) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const side = (list: Position[]) => {
    const out: Position[] = []
    for (const p of list) {
      while (out.length > 1 && turn(out.at(-2)!, out.at(-1)!, p) <= 0) out.pop()
      out.push(p)
    }
    return out
  }
  return [...side(points), ...side(points.reverse())]
}
function farthest(ring: Position[]) {
  const corners = hull(ring)
  let most = 0
  for (const [i, a] of corners.entries())
    for (const b of corners.slice(i + 1)) most = Math.max(most, Math.hypot(a[0] - b[0], a[1] - b[1]))
  return most
}

/** The widest place, over every piece. `null` when the boundary encloses nothing. */
export function openingWidth(shape: Shape, within = 0.25): OpeningWidth | null {
  let best: OpeningWidth | null = null
  let longest = 0
  for (const rings of shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates) {
    const edges = edgesOf(rings)
    longest = Math.max(longest, farthest(rings[0]))
    const { x, y, depth: radius } = deepest(edges, within)
    if (!(radius > 0) || radius * 2 <= (best?.metres ?? 0)) continue
    let edge: Point = [x, y]
    let nearest = Infinity
    for (let i = 0; i < edges.length; i += 4) {
      const p = closest(x, y, edges[i], edges[i + 1], edges[i + 2], edges[i + 3])
      const d = Math.hypot(p[0] - x, p[1] - y)
      if (d < nearest) [nearest, edge] = [d, p]
    }
    best = { metres: radius * 2, centre: [x, y], line: [edge, [2 * x - edge[0], 2 * y - edge[1]]], longest }
  }
  return best && { ...best, longest }
}

/** The circle itself, for a map. */
export function widthCircle({ centre: [x, y], metres }: OpeningWidth): Point[] {
  return Array.from({ length: 65 }, (_, i) => {
    const angle = ((i % 64) / 32) * Math.PI
    return [x + (metres / 2) * Math.cos(angle), y + (metres / 2) * Math.sin(angle)]
  })
}
