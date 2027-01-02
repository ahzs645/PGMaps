import clipping, { type Pair } from 'polygon-clipping'
import type { Cloud } from '../cloud'
import { TILE_SIZE_M } from '../tileMetrics'

export type XY = Pair
export type Operation = 'include' | 'exclude'
export interface Outline {
  operation: Operation
  vertices: XY[]
}

// Local plot metres. Rings are open in memory and closed only for GIS operations.
export const MAX_OUTLINES = 32
export const MAX_VERTICES = 512
export const millimetres = (v: number) => Math.round(v * 1000) / 1000

/** Detail returns still have plot XY. Change the drawing frame without reordering any source row. */
export function boundaryFrame(cloud: Cloud): Cloud {
  if (!cloud.detailTile) return cloud
  const tile = cloud.tiles?.find(({ fm }) => fm.tile_id === cloud.detailTile)?.fm
  if (!tile) throw Error('The selected detail tile has no footprint.')
  const origin: XY = [tile.tile_xmin, tile.tile_ymin]
  const dx = origin[0] - cloud.origin[0],
    dy = origin[1] - cloud.origin[1]
  const positions = cloud.positions.slice()
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] -= dx
    positions[i + 1] -= dy
  }
  return { ...cloud, positions, origin, size: TILE_SIZE_M, id: cloud.id + '-tile-' + cloud.detailTile }
}

const cross = ([x, y]: XY, b: XY, c: XY) => (b[0] - x) * (c[1] - y) - (b[1] - y) * (c[0] - x)
const side = (a: XY, b: XY, c: XY) => {
  const d = cross(a, b, c)
  return Math.abs(d) < 1e-9 ? 0 : Math.sign(d)
}

function intersects(a: XY, b: XY, c: XY, d: XY) {
  for (const k of [0, 1])
    if (Math.min(a[k], b[k]) > Math.max(c[k], d[k]) || Math.max(a[k], b[k]) < Math.min(c[k], d[k])) return false
  return side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0
}
function signedArea(vertices: XY[]) {
  let area = 0
  for (let i = 1; i < vertices.length - 1; i++) area += cross(vertices[0], vertices[i], vertices[i + 1])
  return area / 2
}

/** Check simple topology before applying a drawing or trusting an imported polygon. */
export function outline(operation: Operation, input: XY[], size: number): Outline {
  const n = input.length
  if (n < 3 || n > MAX_VERTICES) throw Error('Use 3 to 512 vertices per outline.')
  const vertices: XY[] = input.map(([x, y]) => [millimetres(x), millimetres(y)])
  if (vertices.some(([x, y]) => !Number.isFinite(x + y) || x < 0 || y < 0 || x > size || y > size))
    throw Error('This outline extends beyond the selected plot.')
  if (new Set(vertices.map((v) => v.join(','))).size < n) throw Error('Remove repeated vertices.')
  for (let i = 0; i < n; i++) {
    const a = vertices[i],
      b = vertices[(i + 1) % n],
      c = vertices[(i + 2) % n]
    if (!side(a, b, c) && (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0)
      throw Error('An edge doubles back over itself.')
    for (let j = i + 2; j < n; j++)
      if (!(i === 0 && j === n - 1) && intersects(a, b, vertices[j], vertices[(j + 1) % n]))
        throw Error('The outline crosses itself. Undo a vertex and try again.')
  }
  const area = signedArea(vertices)
  if (Math.abs(area) < 1e-6) throw Error('Draw an outline with positive area.')
  return { operation, vertices: area > 0 ? vertices : vertices.reverse() }
}

export const plotSquare = (size: number): XY[] => [
  [0, 0],
  [size, 0],
  [size, size],
  [0, size],
]

/** Erode a convex inclusion by clipping against each edge translated into the interior. */
export function inset(vertices: XY[], metres: number, size: number): Outline {
  if (!Number.isFinite(metres) || metres < 0.01) throw Error('Choose an inset of at least 0.01 m.')
  const ring = outline('include', vertices, size).vertices
  if (ring.some((v, i) => side(v, ring[(i + 1) % ring.length], ring[(i + 2) % ring.length]) < 0))
    throw Error('Inset requires a convex inclusion. Edit the inward corners first.')
  let result = ring
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length]
    const offset = metres * Math.hypot(b[0] - a[0], b[1] - a[1])
    const next: XY[] = []
    for (let j = 0; j < result.length; j++) {
      const p = result[j],
        q = result[(j + 1) % result.length]
      const u = cross(a, b, p) - offset,
        v = cross(a, b, q) - offset
      if (u >= 0) next.push(p)
      if (u * v < 0) {
        const t = u / (u - v)
        next.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])])
      }
    }
    result = next
  }
  if (result.length < 3 || signedArea(result) < 1e-6) throw Error('Inset is too large. Choose a smaller distance.')
  return outline('include', result, size)
}

/** Include the edge itself. Exclusions are tested last, so their edges are always removed. */
function prepare({ vertices }: Outline) {
  const minX = Math.min(...vertices.map((p) => p[0])),
    maxX = Math.max(...vertices.map((p) => p[0]))
  const minY = Math.min(...vertices.map((p) => p[1])),
    maxY = Math.max(...vertices.map((p) => p[1]))
  // Positions are Float32 local XY. At 100 m the last representable step is about 8 micrometres.
  const eps = 0.00001
  const edges = vertices.map(([x, y], i) => {
    const [u, v] = vertices[(i + 1) % vertices.length]
    return { x, y, u, v, dx: u - x, dy: v - y, tolerance: eps * Math.hypot(u - x, v - y) }
  })
  const bin = (y: number) => Math.max(0, Math.min(31, Math.floor((32 * (y - minY)) / (maxY - minY))))
  const rows = Array.from({ length: 32 }, (_, i) =>
    edges.filter(({ y, v }) => bin(Math.min(y, v) - eps) <= i && bin(Math.max(y, v) + eps) >= i),
  )
  return (x: number, y: number) => {
    if (x < minX - eps || x > maxX + eps || y < minY - eps || y > maxY + eps) return false
    let inside = false
    for (const edge of rows[bin(y)]) {
      const d = edge.dx * (y - edge.y) - edge.dy * (x - edge.x)
      if (
        Math.abs(d) <= edge.tolerance &&
        x >= Math.min(edge.x, edge.u) - eps &&
        x <= Math.max(edge.x, edge.u) + eps &&
        y >= Math.min(edge.y, edge.v) - eps &&
        y <= Math.max(edge.y, edge.v) + eps
      )
        return true
      const crossesRow = edge.y > y !== edge.v > y
      if (crossesRow && d * edge.dy > 0) inside = !inside
    }
    return inside
  }
}

/** What a mask was made from, to go on editing it and to apply it to returns that load later. */
export interface BoundaryEdit {
  ids: Uint32Array
  outlines: Outline[]
  history: Outline[][]
  count: number
  area: number
}
// The controller owns the mask across view changes. Releasing it also releases the private edit history.
export const boundaryEdits = new WeakMap<Uint8Array, BoundaryEdit>()
export const boundaryOutlines = (mask: Uint8Array) => boundaryEdits.get(mask)?.outlines ?? null

export function evaluateBoundaries(cloud: Pick<Cloud, 'size' | 'positions' | 'ids'>, outlines: Outline[]) {
  if (outlines.length > MAX_OUTLINES || outlines.reduce((n, s) => n + s.vertices.length, 0) > MAX_VERTICES)
    throw Error('Use at most 32 outlines and 512 vertices in total.')
  const include = outlines.filter((s) => s.operation === 'include')
  const exclude = outlines.filter((s) => s.operation === 'exclude')
  const polygon = ({ vertices }: Outline) => [[...vertices, vertices[0]]]
  const base = include.length
    ? clipping.union(polygon(include[0]), ...include.slice(1).map(polygon))
    : [[plotSquare(cloud.size)]]
  const region = exclude.length ? clipping.difference(base, ...exclude.map(polygon)) : base
  const area = region.reduce(
    (n, rings) => n + rings.reduce((sum, r, i) => sum + (i === 0 ? 1 : -1) * Math.abs(signedArea(r)), 0),
    0,
  )
  const keep = include.map(prepare),
    remove = exclude.map(prepare)
  const mask = new Uint8Array(cloud.ids.length)
  let count = 0
  for (let i = 0; i < mask.length; i++) {
    const x = cloud.positions[3 * i],
      y = cloud.positions[3 * i + 1]
    let retained = keep.length === 0
    for (const contains of keep)
      if (contains(x, y)) {
        retained = true
        break
      }
    if (!retained) continue
    for (const contains of remove)
      if (contains(x, y)) {
        retained = false
        break
      }
    if (retained) {
      mask[i] = 1
      count++
    }
  }
  return { mask, count, area }
}
