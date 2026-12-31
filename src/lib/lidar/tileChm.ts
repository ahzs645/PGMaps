/**
 * A 1 m canopy height model from one LidarBC LAZ tile, by FAIB's method as lidR runs it
 * (`scripts/lidar/chm-compare/chm_lidr.R`, `p2r_1m`):
 *
 * 1. Drop withheld returns and classes 7 (noise) and 18 (high noise).
 * 2. Triangulate the ground returns (classes 2 and 9), keeping the lowest of returns that share a
 *    position, as lidR's `tin()` does.
 * 3. Take each kept return's height above the triangle under it. A return outside the triangulation
 *    takes lidR's extrapolation: the inverse-distance mean of the three nearest ground returns within
 *    50 m, else the nearest one.
 * 4. Drop heights above 80 m; each cell takes the highest return in it; a cell below 0 reads 0.
 *
 * The file is decoded twice, chunk by chunk, and never held whole: the first pass keeps ground returns,
 * the second normalises every return and keeps one value a cell. Ground from neighbouring tiles
 * (`extraGround`) closes the triangulation over the tile's edge.
 *
 * No DOM and no network: chunks arrive through `read` and the LAZ decoder is passed in, so the unit
 * tests run this on laz-perf's Node build.
 */
import Delaunator from 'delaunator'
import type { LazPerf } from 'laz-perf'
import type { LazChunk } from './lazChunkTable'
import type { LargeLazPlan, NativeBox } from './largeLaz'

export const CHM_CELL_M = 1
export const CHM_MAX_HEIGHT_M = 80
export const CHM_GROUND_CLASSES = [2, 9] as const
export const CHM_DROPPED_CLASSES = [7, 18] as const
/** lidR's `knnidw(3, 1, 50)`: neighbours, power and search radius for returns outside the triangulation. */
export const CHM_EXTRAPOLATE = { k: 3, power: 1, radiusM: 50 } as const
/** Ground from neighbouring tiles is read this far past the tile's edge (the chunk study's buffer). */
export const CHM_NEIGHBOUR_BUFFER_M = 20

/** Ground returns in real coordinates: x, y interleaved, and z. */
export interface GroundPoints {
  xy: Float64Array
  z: Float64Array
}

export interface HeightMesh extends GroundPoints {
  triangles: Uint32Array
  halfedges: Int32Array
}

/** All views share the worker's fixed linear memory. The walk returns the length
 * of the completed prefix and leaves the next JS walk's triangle and edge in cursor. */
export interface HeightBatch extends HeightMesh {
  xyz: Float64Array
  heights: Float64Array
  cursor: Uint32Array
  normalize: (scale: number, ox: number, oy: number, count: number, last: number, flip: number) => number
}
/** A successful factory may consume the original mesh. Failure must leave it usable. */
export type HeightFactory = (mesh: HeightMesh) => HeightBatch | 'unavailable' | 'memory-limit' | 'setup-failed'

export interface ChmGrid {
  /** Cell edges in the file's CRS. */
  west: number
  north: number
  width: number
  height: number
  cellM: number
  /** Row-major from the north-west corner; NaN where no return fell. */
  values: Float32Array
}

export interface TileChmStats {
  points: number
  kept: number
  dropped: { withheld: number; noise: number; aboveMax: number }
  ground: number
  groundDuplicates: number
  neighbourGround: number
  triangles: number
  /** Returns outside the triangulation: inverse-distance within 50 m, else the nearest ground return. */
  extrapolated: number
  nearest: number
  emptyCells: number
  timingsMs: { ground: number; triangulate: number; heights: number }
  /** Successful decoder calls across this tile's model and any fresh edge read. */
  decompression?: { batchCalls: number; batchPoints: number; pointCalls: number }
  /** Absent on older records. Setup and batch times are included in the height pass. */
  normalization?: {
    engine: 'javascript' | 'rust-wasm' | 'mixed'
    reason?: 'unavailable' | 'memory-limit' | 'setup-failed' | 'runtime-failed'
    wasmPoints: number
    wasmBytes: number
    batches: number
    setupMs: number
    kernelMs: number
  }
  /** Folder runs only. Full point decodes in this run, including the shared edge pass. */
  reads?: {
    passes: 2 | 3
    cache: 'reused' | 'overflow' | 'unbudgeted' | 'saved-edges' | 'none'
    cachedPoints: number
    cachedBytes: number
    edgeMs: number
  }
}

/** Each packed row is raw integer X, Y, Z and class with the withheld bit at 8.
 * The view expires on the next decode. A null result requests full decoding. */
export type PointDecoder =
  | LazPerf
  | {
      decodeXYZ(bytes: Uint8Array, points: number): Int32Array | null
      fallback: () => Promise<LazPerf>
      batchCalls: number
      batchPoints: number
    }

export interface TileChmInput {
  module: PointDecoder | null
  plan: LargeLazPlan
  read: (chunk: LazChunk) => Promise<Uint8Array>
  /** Complete class 2 and 9 returns from this file's edge scan, as ordered raw LAS triples. */
  ownGround?: readonly Int32Array[]
  /** Ground returns read from neighbouring tiles (`groundNear`), in this file's CRS. */
  extraGround?: readonly GroundPoints[]
  /** Cells to write; defaults to the file's extent on whole metres. */
  box?: NativeBox
  cellM?: number
  maxHeightM?: number
  /** Optional browser adapter. The default has no browser or WASM dependency. */
  heightFactory?: HeightFactory
  onProgress?: (phase: 'ground' | 'triangulate' | 'heights', done: number, total: number) => void
  signal?: AbortSignal
  now?: () => number
}

/** Where a point record keeps its class and withheld flag, by LAS point format. */
export function classFields(format: number): {
  classByte: number
  classMask: number
  withheldByte: number
  withheldBit: number
} {
  if (format >= 6) return { classByte: 16, classMask: 0xff, withheldByte: 15, withheldBit: 0x04 }
  return { classByte: 15, classMask: 0x1f, withheldByte: 15, withheldBit: 0x80 }
}

/** A point as the decoder hands it over: integer coordinates and the record's flags. */
type Visit = (xi: number, yi: number, zi: number, cls: number, withheld: boolean) => void

/** Decode every chunk of the plan, in order, calling `visit` for each record. */
export async function eachPoint(
  decoder: PointDecoder | null,
  plan: LargeLazPlan,
  read: (chunk: LazChunk) => Promise<Uint8Array>,
  visit: Visit,
  progress?: (done: number, total: number) => void,
  signal?: AbortSignal,
) {
  const { header } = plan
  const batch = decoder && 'decodeXYZ' in decoder ? decoder : null
  let module = decoder && !('decodeXYZ' in decoder) ? decoder : null
  const length = header.pointLength
  const { classByte, classMask, withheldByte, withheldBit } = classFields(header.pointFormat)
  let input = 0,
    inputSize = 0,
    output = 0,
    done = 0
  try {
    for (const chunk of plan.chunks) {
      if (signal?.aborted) throw signal.reason ?? new DOMException('Cancelled', 'AbortError')
      const bytes = await read(chunk)
      if (bytes.byteLength !== chunk.bytes) throw Error('The file ended early. It may be truncated; download it again.')
      const rows = header.compressed && batch?.decodeXYZ(bytes, chunk.points)
      if (rows) {
        for (let p = 0; p < rows.length; p += 4) {
          const flags = rows[p + 3]
          visit(rows[p], rows[p + 1], rows[p + 2], flags & 255, (flags & 256) !== 0)
        }
      } else if (!header.compressed) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        for (let i = 0, p = 0; i < chunk.points; i++, p += length)
          visit(
            view.getInt32(p, true),
            view.getInt32(p + 4, true),
            view.getInt32(p + 8, true),
            bytes[p + classByte] & classMask,
            (bytes[p + withheldByte] & withheldBit) !== 0,
          )
      } else {
        if (!module && batch) module = await batch.fallback()
        if (!module) throw Error('A LAZ decoder is needed for this file.')
        if (bytes.byteLength > inputSize) {
          if (input) module._free(input)
          inputSize = Math.max(bytes.byteLength, inputSize * 2, 1 << 20)
          input = module._malloc(inputSize)
          if (!input) throw Error('Not enough browser memory to decode this file.')
        }
        if (!output) output = module._malloc(Math.max(64, length))
        module.HEAPU8.set(bytes, input)
        const decoder = new module.ChunkDecoder()
        try {
          decoder.open(header.pointFormat, length, input)
          let heap = module.HEAPU8,
            ints = new Int32Array(heap.buffer)
          const slot = output >> 2
          for (let i = 0; i < chunk.points; i++) {
            decoder.getPoint(output)
            if (heap.buffer !== module.HEAPU8.buffer) {
              heap = module.HEAPU8
              ints = new Int32Array(heap.buffer)
            }
            visit(
              ints[slot],
              ints[slot + 1],
              ints[slot + 2],
              heap[output + classByte] & classMask,
              (heap[output + withheldByte] & withheldBit) !== 0,
            )
          }
        } finally {
          decoder.delete()
        }
      }
      done += chunk.points
      progress?.(done, header.points)
    }
  } finally {
    if (module && input) module._free(input)
    if (module && output) module._free(output)
  }
}

/** A growable list of ground returns, kept relative to an origin so the triangulation stays exact. */
class GroundList {
  xy: Float64Array
  z: Float64Array
  n = 0
  constructor(
    readonly ox: number,
    readonly oy: number,
    capacity = 1 << 15,
  ) {
    this.xy = new Float64Array(2 * capacity)
    this.z = new Float64Array(capacity)
  }
  push(x: number, y: number, z: number) {
    if (this.n === this.z.length) {
      const xy = new Float64Array(this.xy.length * 2)
      xy.set(this.xy)
      this.xy = xy
      const zz = new Float64Array(this.z.length * 2)
      zz.set(this.z)
      this.z = zz
    }
    this.xy[2 * this.n] = x - this.ox
    this.xy[2 * this.n + 1] = y - this.oy
    this.z[this.n++] = z
  }
}

/**
 * Points sorted into square buckets (counting sort): `order` lists point indices bucket by bucket and
 * `start[b]..start[b + 1]` are bucket `b`'s.
 */
interface Buckets {
  x0: number
  y0: number
  size: number
  cols: number
  rows: number
  start: Uint32Array
  order: Uint32Array
}
function bucketPoints(xy: Float64Array, n: number, size: number): Buckets {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  for (let i = 0; i < n; i++) {
    const x = xy[2 * i],
      y = xy[2 * i + 1]
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  if (!n) x0 = y0 = x1 = y1 = 0
  const cols = Math.max(1, Math.floor((x1 - x0) / size) + 1),
    rows = Math.max(1, Math.floor((y1 - y0) / size) + 1)
  const start = new Uint32Array(cols * rows + 1)
  const cell = new Uint32Array(n)
  for (let i = 0; i < n; i++) {
    const b = Math.floor((xy[2 * i + 1] - y0) / size) * cols + Math.floor((xy[2 * i] - x0) / size)
    cell[i] = b
    start[b + 1]++
  }
  for (let b = 0; b < cols * rows; b++) start[b + 1] += start[b]
  const fill = start.slice(0, cols * rows)
  const order = new Uint32Array(n)
  for (let i = 0; i < n; i++) order[fill[cell[i]]++] = i
  return { x0, y0, size, cols, rows, start, order }
}

/**
 * Keep the lowest of ground returns at the same position (lidR's degenerated ground points). Returns
 * the kept count; the lists are compacted in place.
 */
function dropDuplicateGround(g: GroundList): number {
  const n = g.n
  if (n < 2) return 0
  const b = bucketPoints(g.xy, n, 1)
  const keep = new Uint8Array(n).fill(1)
  let dropped = 0
  for (let k = 0; k < b.cols * b.rows; k++) {
    const s = b.start[k],
      e = b.start[k + 1]
    for (let i = s; i < e; i++) {
      const a = b.order[i]
      if (!keep[a]) continue
      for (let j = i + 1; j < e; j++) {
        const c = b.order[j]
        if (!keep[c] || g.xy[2 * a] !== g.xy[2 * c] || g.xy[2 * a + 1] !== g.xy[2 * c + 1]) continue
        // The same position: keep the lower.
        if (g.z[c] < g.z[a]) {
          g.z[a] = g.z[c]
        }
        keep[c] = 0
        dropped++
      }
    }
  }
  if (!dropped) return 0
  let w = 0
  for (let i = 0; i < n; i++) {
    if (!keep[i]) continue
    g.xy[2 * w] = g.xy[2 * i]
    g.xy[2 * w + 1] = g.xy[2 * i + 1]
    g.z[w++] = g.z[i]
  }
  g.n = w
  return dropped
}

/** Ground height under any point: the triangulation inside it, lidR's extrapolation outside. */
export class GroundSurface {
  triangles: Uint32Array
  halfedges: Int32Array
  private xy: Float64Array
  private z: Float64Array
  private readonly buckets: Buckets
  /** A triangle touching each ground point, to start a walk near a query. */
  private readonly pointTriangle: Int32Array
  private last = 0
  private flip = 0
  extrapolated = 0
  nearest = 0

  constructor(
    ground: { xy: Float64Array; z: Float64Array; n: number },
    readonly ox: number,
    readonly oy: number,
  ) {
    const n = ground.n
    this.xy = ground.xy.subarray(0, 2 * n)
    this.z = ground.z.subarray(0, n)
    if (n < 3) throw Error('Too few ground returns to model the ground (classes 2 and 9).')
    const d = new Delaunator(this.xy)
    this.triangles = d.triangles
    this.halfedges = d.halfedges
    if (!this.triangles.length) throw Error('The ground returns lie on a line; the ground cannot be modelled.')
    this.pointTriangle = new Int32Array(n).fill(-1)
    for (let e = 0; e < this.triangles.length; e++) this.pointTriangle[this.triangles[e]] = Math.floor(e / 3)
    this.buckets = bucketPoints(this.xy, n, 5)
  }

  /** Transfers ownership of the ground arrays and Delaunator mesh to the
   * factory. Extrapolation and recovery use the same doubles and indices. */
  prepareBatch(factory: HeightFactory) {
    const { xy, z, triangles, halfedges } = this
    const batch = factory({ xy, z, triangles, halfedges })
    if (typeof batch !== 'string') {
      this.xy = batch.xy
      this.z = batch.z
      this.triangles = batch.triangles
      this.halfedges = batch.halfedges
    }
    return batch
  }

  normalizeBatch(batch: HeightBatch, scale: number, count: number) {
    // Only commit the new cursor after the complete call returns. A trap
    // replays the pending batch from the same starting triangle in JS.
    const done = batch.normalize(scale, this.ox, this.oy, count, this.last, this.flip)
    this.last = batch.cursor[0]
    this.flip = batch.cursor[1]
    return done
  }

  outsideHeight(x: number, y: number) {
    return this.extrapolate(x - this.ox, y - this.oy)
  }

  /** Ground height at a point in the file's CRS. */
  heightAt(x: number, y: number): number {
    const px = x - this.ox,
      py = y - this.oy
    const t = this.locate(px, py)
    if (t >= 0) {
      const { xy, z } = this
      const a = this.triangles[3 * t],
        b = this.triangles[3 * t + 1],
        c = this.triangles[3 * t + 2]
      const ax = xy[2 * a],
        ay = xy[2 * a + 1],
        bx = xy[2 * b],
        by = xy[2 * b + 1],
        cx = xy[2 * c],
        cy = xy[2 * c + 1]
      const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
      if (det !== 0) {
        const wa = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / det
        const wb = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / det
        return wa * z[a] + wb * z[b] + (1 - wa - wb) * z[c]
      }
    }
    return this.extrapolate(px, py)
  }

  /** The triangle holding (px, py) in local coordinates, or -1 outside the triangulation. */
  private locate(px: number, py: number): number {
    const { triangles, halfedges, xy } = this
    let t = this.last
    // A walk from the last triangle is short because returns arrive along scan lines; a long one restarts
    // from a triangle touching a nearby ground point.
    for (let attempt = 0; attempt < 2; attempt++) {
      let steps = 0
      walk: while (steps++ < 4096) {
        this.flip = (this.flip + 1) % 3
        for (let k = 0; k < 3; k++) {
          const e = 3 * t + ((k + this.flip) % 3)
          const a = triangles[e],
            b = triangles[e % 3 === 2 ? e - 2 : e + 1],
            c = triangles[e % 3 === 0 ? e + 2 : e - 1]
          const ax = xy[2 * a],
            ay = xy[2 * a + 1],
            bx = xy[2 * b],
            by = xy[2 * b + 1]
          const side = (bx - ax) * (py - ay) - (by - ay) * (px - ax)
          const third = (bx - ax) * (xy[2 * c + 1] - ay) - (by - ay) * (xy[2 * c] - ax)
          // Strictly across this edge from the triangle's third corner.
          if (side * third < 0) {
            const h = halfedges[e]
            if (h < 0) {
              this.last = t
              return -1
            }
            t = Math.floor(h / 3)
            continue walk
          }
        }
        this.last = t
        return t
      }
      const seed = this.nearestPoint(px, py, Infinity)
      t = seed < 0 ? 0 : Math.max(0, this.pointTriangle[seed])
    }
    return -1
  }

  /** The nearest ground point within `radius` (local coordinates), or -1. */
  private nearestPoint(px: number, py: number, radius: number): number {
    const found = this.knn(px, py, 1, radius)
    return found.length ? found[0][0] : -1
  }

  /** Up to `k` nearest ground points within `radius`, nearest first, as [index, distance]. */
  private knn(px: number, py: number, k: number, radius: number): [number, number][] {
    const { x0, y0, size, cols, rows, start, order } = this.buckets
    const best: [number, number][] = []
    const bc = Math.floor((px - x0) / size),
      br = Math.floor((py - y0) / size)
    const maxRing = Math.max(cols, rows) + Math.abs(bc) + Math.abs(br) + 1
    for (let ring = 0; ring <= maxRing; ring++) {
      // Every point in a later ring is at least (ring - 1) buckets away.
      const reach = Math.max(0, ring - 1) * size
      if (reach > radius || (best.length === k && reach > best[k - 1][1])) break
      for (let r = br - ring; r <= br + ring; r++) {
        if (r < 0 || r >= rows) continue
        const edge = r === br - ring || r === br + ring
        for (let c = bc - ring; c <= bc + ring; c += edge ? 1 : 2 * ring || 1) {
          if (c < 0 || c >= cols) continue
          const b = r * cols + c
          for (let i = start[b]; i < start[b + 1]; i++) {
            const p = order[i]
            const d = Math.hypot(this.xy[2 * p] - px, this.xy[2 * p + 1] - py)
            if (d > radius || (best.length === k && d >= best[k - 1][1])) continue
            let at = best.length === k ? k - 1 : best.length
            if (best.length < k) best.push([p, d])
            while (at > 0 && best[at - 1][1] > d) {
              best[at] = best[at - 1]
              at--
            }
            best[at] = [p, d]
          }
          if (ring === 0) break
        }
      }
    }
    return best
  }

  /** lidR's `knnidw(3, 1, 50)`, then the nearest ground return when none lies within 50 m. */
  private extrapolate(px: number, py: number): number {
    const { k, power, radiusM } = CHM_EXTRAPOLATE
    const near = this.knn(px, py, k, radiusM)
    if (near.length) {
      this.extrapolated++
      let sw = 0,
        sz = 0
      for (const [p, d] of near) {
        if (d === 0) return this.z[p]
        const w = 1 / d ** power
        sw += w
        sz += w * this.z[p]
      }
      return sz / sw
    }
    this.nearest++
    const p = this.nearestPoint(px, py, Infinity)
    return this.z[p]
  }
}

/** The file's extent on whole cells, as lidR lays out its raster. */
export function chmLayout(box: NativeBox, cellM = CHM_CELL_M) {
  const west = Math.floor(box[0] / cellM) * cellM,
    south = Math.floor(box[1] / cellM) * cellM
  const east = Math.ceil(box[2] / cellM) * cellM,
    north = Math.ceil(box[3] / cellM) * cellM
  return {
    west,
    north,
    width: Math.max(1, Math.round((east - west) / cellM)),
    height: Math.max(1, Math.round((north - south) / cellM)),
    cellM,
  }
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/**
 * Ground returns of one file inside any of `boxes` (its neighbours' reach over its edges), in real
 * coordinates. With a budget, retain the same file's ground as exact raw LAS integers for its
 * own model. Only a complete scan is usable. If the budget runs out, still finish lending edges.
 */
export async function groundNear(
  module: PointDecoder | null,
  plan: LargeLazPlan,
  read: (chunk: LazChunk) => Promise<Uint8Array>,
  boxes: readonly NativeBox[],
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
  cacheBytes = 0,
): Promise<GroundPoints & { ownGround?: Int32Array[] }> {
  const { scale, offset } = plan.header
  const g = new GroundList(0, 0)
  if (!boxes.length) return { xy: new Float64Array(), z: new Float64Array() }
  let remaining = Math.min(plan.header.points, Math.floor(cacheBytes / 12))
  let ownGround: Int32Array[] | undefined = remaining > 0 ? [] : undefined
  let chunk = new Int32Array(0)
  let at = 0
  const retain = (x: number, y: number, z: number) => {
    if (!ownGround) return
    if (at === chunk.length) {
      const count = Math.min(65536, remaining)
      try {
        chunk = new Int32Array(3 * count)
      } catch (e) {
        if (!(e instanceof RangeError)) throw e
        chunk = new Int32Array(0)
      }
      if (!chunk.length) {
        ownGround = undefined
        return
      }
      ownGround.push(chunk)
      remaining -= count
      at = 0
    }
    chunk[at++] = x
    chunk[at++] = y
    chunk[at++] = z
  }
  await eachPoint(
    module,
    plan,
    read,
    (xi, yi, zi, cls, withheld) => {
      if (withheld || (cls !== 2 && cls !== 9)) return
      retain(xi, yi, zi)
      const x = xi * scale[0] + offset[0],
        y = yi * scale[1] + offset[1]
      for (const box of boxes)
        if (x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]) {
          g.push(x, y, zi * scale[2] + offset[2])
          return
        }
    },
    onProgress,
    signal,
  )
  if (ownGround?.length) ownGround[ownGround.length - 1] = chunk.subarray(0, at)
  return { xy: g.xy.slice(0, 2 * g.n), z: g.z.slice(0, g.n), ownGround }
}

/** The ground returns of `points` inside `box`. */
export function groundInBox(points: GroundPoints, box: NativeBox): GroundPoints {
  const n = points.z.length
  const keep: number[] = []
  for (let i = 0; i < n; i++) {
    const x = points.xy[2 * i],
      y = points.xy[2 * i + 1]
    if (x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]) keep.push(i)
  }
  const xy = new Float64Array(2 * keep.length),
    z = new Float64Array(keep.length)
  keep.forEach((i, k) => {
    xy[2 * k] = points.xy[2 * i]
    xy[2 * k + 1] = points.xy[2 * i + 1]
    z[k] = points.z[i]
  })
  return { xy, z }
}

export async function tileChm(input: TileChmInput): Promise<{ grid: ChmGrid; stats: TileChmStats }> {
  const { module, plan, read, signal } = input
  const clock = input.now ?? now
  const cellM = input.cellM ?? CHM_CELL_M
  const maxHeight = input.maxHeightM ?? CHM_MAX_HEIGHT_M
  const { scale, offset, min, max } = plan.header
  const layout = chmLayout(input.box ?? [min[0], min[1], max[0], max[1]], cellM)
  const stats: TileChmStats = {
    points: plan.header.points,
    kept: 0,
    dropped: { withheld: 0, noise: 0, aboveMax: 0 },
    ground: 0,
    groundDuplicates: 0,
    neighbourGround: 0,
    triangles: 0,
    extrapolated: 0,
    nearest: 0,
    emptyCells: 0,
    timingsMs: { ground: 0, triangulate: 0, heights: 0 },
  }

  // Pass 1: ground. Replaying the integers uses exactly the same coordinate arithmetic
  // and order as decoding again, including for negative coordinates and duplicate points.
  let t0 = clock()
  const { ownGround, extraGround = [] } = input
  const capacity = ownGround
    ? Math.max(1, ownGround.reduce((n, a) => n + a.length / 3, 0) + extraGround.reduce((n, g) => n + g.z.length, 0))
    : undefined
  const ground = new GroundList(layout.west, layout.north, capacity)
  const addGround = (xi: number, yi: number, zi: number) =>
    ground.push(xi * scale[0] + offset[0], yi * scale[1] + offset[1], zi * scale[2] + offset[2])
  if (ownGround) {
    for (const chunk of ownGround) {
      if (signal?.aborted) throw signal.reason ?? new DOMException('Cancelled', 'AbortError')
      for (let p = 0; p < chunk.length; p += 3) addGround(chunk[p], chunk[p + 1], chunk[p + 2])
    }
  } else {
    await eachPoint(
      module,
      plan,
      read,
      (xi, yi, zi, cls, withheld) => {
        if (!withheld && (cls === 2 || cls === 9)) addGround(xi, yi, zi)
      },
      (done, total) => input.onProgress?.('ground', done, total),
      signal,
    )
  }
  stats.ground = ground.n
  for (const extra of extraGround) {
    for (let i = 0; i < extra.z.length; i++) ground.push(extra.xy[2 * i], extra.xy[2 * i + 1], extra.z[i])
    stats.neighbourGround += extra.z.length
  }
  stats.timingsMs.ground = clock() - t0

  t0 = clock()
  input.onProgress?.('triangulate', 0, 1)
  stats.groundDuplicates = dropDuplicateGround(ground)
  const surface = new GroundSurface(ground, layout.west, layout.north)
  stats.triangles = surface.triangles.length / 3
  input.onProgress?.('triangulate', 1, 1)
  stats.timingsMs.triangulate = clock() - t0

  // Pass 2: heights above ground, the highest a cell.
  t0 = clock()
  const { west, north, width, height } = layout
  const values = new Float32Array(width * height).fill(NaN)
  const zScale = scale[2]
  const normalization: NonNullable<TileChmStats['normalization']> = {
    engine: 'javascript',
    wasmBytes: 0,
    wasmPoints: 0,
    batches: 0,
    setupMs: 0,
    kernelMs: 0,
  }
  stats.normalization = normalization
  let batch: HeightBatch | undefined
  if (input.heightFactory) {
    const start = clock()
    const prepared = surface.prepareBatch(input.heightFactory)
    if (typeof prepared === 'string') normalization.reason = prepared
    else {
      batch = prepared
      normalization.wasmBytes = batch.xyz.buffer.byteLength
      // The ground list is local to this tile. Drop its old storage too.
      ground.xy = batch.xy
      ground.z = batch.z
    }
    normalization.setupMs = clock() - start
  }
  const record = (x: number, y: number, h: number) => {
    if (h > maxHeight) {
      stats.dropped.aboveMax++
      return
    }
    stats.kept++
    let col = Math.floor((x - west) / cellM),
      row = Math.floor((north - y) / cellM)
    if (col === width) col--
    if (row === height) row--
    if (col < 0 || row < 0 || col >= width || row >= height) return
    const at = row * width + col
    if (!(values[at] >= h)) values[at] = h
  }
  // lidR writes the normalized height back at the file's precision.
  const rounded = (z: number, base: number) => Math.round((z - base) / zScale) * zScale
  let pending = 0
  const flush = () => {
    if (!batch || !pending) return
    const { xyz, heights } = batch
    const start = clock()
    let done = 0
    try {
      done = surface.normalizeBatch(batch, zScale, pending)
    } catch {
      normalization.reason = 'runtime-failed'
      batch = undefined
    }
    normalization.kernelMs += clock() - start
    normalization.batches++
    let native = done
    for (let i = 0; i < pending; i++) {
      const x = xyz[3 * i],
        y = xyz[3 * i + 1]
      if (i >= done) record(x, y, rounded(xyz[3 * i + 2], surface.heightAt(x, y)))
      else if (Number.isNaN(heights[i])) {
        native--
        record(x, y, rounded(xyz[3 * i + 2], surface.outsideHeight(x, y)))
      } else record(x, y, heights[i])
    }
    normalization.wasmPoints += native
    pending = 0
  }
  await eachPoint(
    module,
    plan,
    read,
    (xi, yi, zi, cls, withheld) => {
      if (withheld) {
        stats.dropped.withheld++
        return
      }
      if (cls === 7 || cls === 18) {
        stats.dropped.noise++
        return
      }
      const x = xi * scale[0] + offset[0],
        y = yi * scale[1] + offset[1]
      const z = zi * zScale + offset[2]
      if (!batch) return record(x, y, rounded(z, surface.heightAt(x, y)))
      batch.xyz[3 * pending] = x
      batch.xyz[3 * pending + 1] = y
      batch.xyz[3 * pending + 2] = z
      if (++pending === batch.heights.length) flush()
    },
    (done, total) => {
      flush()
      input.onProgress?.('heights', done, total)
    },
    signal,
  )
  if (normalization.wasmPoints) normalization.engine = normalization.reason ? 'mixed' : 'rust-wasm'
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (v !== v) stats.emptyCells++
    else if (v < 0) values[i] = 0
  }
  stats.extrapolated = surface.extrapolated
  stats.nearest = surface.nearest
  stats.timingsMs.heights = clock() - t0
  return { grid: { ...layout, values }, stats }
}
