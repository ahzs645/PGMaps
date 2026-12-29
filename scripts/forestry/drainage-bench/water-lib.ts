/**
 * Grid algorithms for the water-feature bench (`water-features.ts`): depth to water, height above
 * the nearest drainage, slope, incision, distance transforms, rasterising mapped lines and
 * polygons, DEM-error noise and rank statistics. Pure functions on dense row-major grids; nothing
 * here reads files or the DOM, so any of it can move into the app as it is.
 */
import type { SurfaceGrid } from '../../../src/pages/dev-forestry-roads/surfaceGrid'

export type XY = [number, number]

/**
 * Horn's slope as rise over run (not percent). A neighbour off the grid or missing takes the
 * centre cell's height, so edge cells and cells beside gaps get a one-sided slope, never NaN:
 * a NaN slope would cost nothing in {@link depthToWater} and carry water along the grid's edge.
 */
export function hornSlope(grid: SurfaceGrid): Float64Array {
  const { width: w, height: h, values: z, cellM } = grid
  const out = new Float64Array(w * h).fill(NaN)
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const i = r * w + c
      const zi = z[i]
      if (!Number.isFinite(zi)) continue
      const at = (dr: number, dc: number) => {
        const rr = r + dr,
          cc = c + dc
        if (rr < 0 || cc < 0 || rr >= h || cc >= w) return zi
        const v = z[rr * w + cc]
        return Number.isFinite(v) ? v : zi
      }
      const a = at(-1, -1),
        b = at(-1, 0),
        cc = at(-1, 1),
        d = at(0, -1),
        f = at(0, 1),
        g = at(1, -1),
        hh = at(1, 0),
        k = at(1, 1)
      const dzdx = (cc + 2 * f + k - (a + 2 * d + g)) / (8 * cellM)
      const dzdy = (g + 2 * hh + k - (a + 2 * b + cc)) / (8 * cellM)
      out[i] = Math.hypot(dzdx, dzdy)
    }
  return out
}

/** A binary min-heap of cell indices keyed by cost, with lazy deletion. */
class Heap {
  keys: Float64Array
  ids: Int32Array
  size = 0
  constructor(capacity: number) {
    this.keys = new Float64Array(capacity)
    this.ids = new Int32Array(capacity)
  }
  push(key: number, id: number) {
    if (this.size === this.keys.length) {
      const keys = new Float64Array(this.size * 2),
        ids = new Int32Array(this.size * 2)
      keys.set(this.keys)
      ids.set(this.ids)
      this.keys = keys
      this.ids = ids
    }
    let i = this.size++
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.keys[p] <= key) break
      this.keys[i] = this.keys[p]
      this.ids[i] = this.ids[p]
      i = p
    }
    this.keys[i] = key
    this.ids[i] = id
  }
  /** Removes the smallest; returns its id, with its key in `lastKey`. */
  lastKey = 0
  pop(): number {
    const id = this.ids[0]
    this.lastKey = this.keys[0]
    const key = this.keys[--this.size],
      last = this.ids[this.size]
    let i = 0
    for (;;) {
      let child = 2 * i + 1
      if (child >= this.size) break
      if (child + 1 < this.size && this.keys[child + 1] < this.keys[child]) child++
      if (this.keys[child] >= key) break
      this.keys[i] = this.keys[child]
      this.ids[i] = this.ids[child]
      i = child
    }
    this.keys[i] = key
    this.ids[i] = last
    return id
  }
}

/**
 * Cartographic depth to water (Murphy, Ogilvie and Arp 2007; Murphy et al. 2009): the least sum of
 * slope × step length over any path from a cell to a water cell (`source`), in metres. A step
 * from cell i to a neighbour costs the mean of the two cells' slopes (rise/run) times the step's
 * length (√2 cells on a diagonal). Missing cells are walls; cells no water can reach stay NaN.
 */
export function depthToWater(grid: SurfaceGrid, slope: Float64Array, source: Uint8Array): Float64Array {
  const { width: w, height: h, cellM } = grid,
    n = w * h
  const dtw = new Float64Array(n).fill(Infinity)
  const heap = new Heap(1 << 16)
  for (let i = 0; i < n; i++)
    if (source[i] && Number.isFinite(grid.values[i])) {
      dtw[i] = 0
      heap.push(0, i)
    }
  const s = (i: number) => (Number.isFinite(slope[i]) ? slope[i] : 0)
  while (heap.size) {
    const i = heap.pop()
    const d = heap.lastKey
    if (d > dtw[i]) continue
    const r = (i / w) | 0,
      c = i - r * w
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue
        const rr = r + dr,
          cc = c + dc
        if (rr < 0 || cc < 0 || rr >= h || cc >= w) continue
        const j = rr * w + cc
        if (!Number.isFinite(grid.values[j])) continue
        const step = (dr && dc ? Math.SQRT2 : 1) * cellM
        const nd = d + ((s(i) + s(j)) / 2) * step
        if (nd < dtw[j]) {
          dtw[j] = nd
          heap.push(nd, j)
        }
      }
  }
  for (let i = 0; i < n; i++) if (dtw[i] === Infinity) dtw[i] = NaN
  return dtw
}

/**
 * Height above the nearest drainage (Rennó et al. 2008): a cell's elevation minus that of the
 * first `source` cell its D8 flow path reaches (`next`, −1 at an outlet). NaN where the path leaves
 * the grid first. Elevations are the surface as surveyed, not the filled one.
 */
export function heightAboveDrainage(z: ArrayLike<number>, next: Int32Array, source: Uint8Array): Float64Array {
  const n = next.length
  const drain = new Int32Array(n).fill(-2) // −2 unknown, −1 none
  const path = new Int32Array(n)
  for (let start = 0; start < n; start++) {
    if (drain[start] !== -2) continue
    let len = 0,
      i = start,
      found = -1
    for (;;) {
      if (drain[i] !== -2) {
        found = drain[i]
        break
      }
      if (source[i]) {
        found = i
        break
      }
      path[len++] = i
      const j = next[i]
      if (j < 0) break
      i = j
    }
    for (let k = 0; k < len; k++) drain[path[k]] = found
    if (source[i]) drain[i] = i
  }
  const hand = new Float64Array(n)
  for (let i = 0; i < n; i++) hand[i] = drain[i] >= 0 ? z[i] - z[drain[i]] : NaN
  return hand
}

/** Mean of the finite cells in the (2r+1)² window round each cell, from a summed-area table. */
export function boxMean(grid: SurfaceGrid, r: number): Float64Array {
  const { width: w, height: h, values: z } = grid
  const W = w + 1
  const sum = new Float64Array(W * (h + 1)),
    cnt = new Float64Array(W * (h + 1))
  for (let row = 0; row < h; row++)
    for (let col = 0; col < w; col++) {
      const v = z[row * w + col],
        ok = Number.isFinite(v)
      const k = (row + 1) * W + col + 1
      sum[k] = (ok ? v : 0) + sum[k - 1] + sum[k - W] - sum[k - W - 1]
      cnt[k] = (ok ? 1 : 0) + cnt[k - 1] + cnt[k - W] - cnt[k - W - 1]
    }
  const out = new Float64Array(w * h)
  for (let row = 0; row < h; row++)
    for (let col = 0; col < w; col++) {
      const r0 = Math.max(0, row - r),
        r1 = Math.min(h, row + r + 1),
        c0 = Math.max(0, col - r),
        c1 = Math.min(w, col + r + 1)
      const a = r1 * W + c1,
        b = r0 * W + c1,
        c = r1 * W + c0,
        d = r0 * W + c0
      const n = cnt[a] - cnt[b] - cnt[c] + cnt[d]
      out[row * w + col] = n ? (sum[a] - sum[b] - sum[c] + sum[d]) / n : NaN
    }
  return out
}

/** Distance in metres from each cell to the nearest set cell (two-pass 3-4 chamfer, within ~3 %). */
export function distanceTo(mask: Uint8Array, w: number, h: number, cellM: number): Float64Array {
  const INF = 1e12,
    a = cellM,
    b = cellM * Math.SQRT2
  const d = new Float64Array(w * h)
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? 0 : INF
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const i = r * w + c
      let v = d[i]
      if (c > 0) v = Math.min(v, d[i - 1] + a)
      if (r > 0) {
        v = Math.min(v, d[i - w] + a)
        if (c > 0) v = Math.min(v, d[i - w - 1] + b)
        if (c < w - 1) v = Math.min(v, d[i - w + 1] + b)
      }
      d[i] = v
    }
  for (let r = h - 1; r >= 0; r--)
    for (let c = w - 1; c >= 0; c--) {
      const i = r * w + c
      let v = d[i]
      if (c < w - 1) v = Math.min(v, d[i + 1] + a)
      if (r < h - 1) {
        v = Math.min(v, d[i + w] + a)
        if (c < w - 1) v = Math.min(v, d[i + w + 1] + b)
        if (c > 0) v = Math.min(v, d[i + w - 1] + b)
      }
      d[i] = v
    }
  return d
}

/** Cell index of grid coordinates, or −1 outside. */
export function cellOf(grid: SurfaceGrid, x: number, y: number): number {
  const c = Math.round((x - grid.origin[0]) / grid.cellM),
    r = Math.round((grid.origin[1] - y) / grid.cellM)
  return r < 0 || c < 0 || r >= grid.height || c >= grid.width ? -1 : r * grid.width + c
}

/** Points every `stepM` along each line, in grid coordinates. */
export function samplePoints(lines: XY[][], stepM: number): XY[] {
  const out: XY[] = []
  for (const line of lines)
    for (let k = 1; k < line.length; k++) {
      const [ax, ay] = line[k - 1],
        [bx, by] = line[k]
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / stepM))
      for (let s = k === 1 ? 0 : 1; s <= n; s++) out.push([ax + ((bx - ax) * s) / n, ay + ((by - ay) * s) / n])
    }
  return out
}

/** Set every cell a line passes through (sampled at half a cell). */
export function rasteriseLines(grid: SurfaceGrid, lines: XY[][]): Uint8Array {
  const mask = new Uint8Array(grid.width * grid.height)
  for (const [x, y] of samplePoints(lines, grid.cellM / 2)) {
    const i = cellOf(grid, x, y)
    if (i >= 0) mask[i] = 1
  }
  return mask
}

/** Even-odd fill of polygons (rings in grid coordinates, holes included) at cell centres. */
export function rasterisePolygons(grid: SurfaceGrid, polygons: XY[][][]): Uint8Array {
  const { width: w, height: h, cellM } = grid
  const mask = new Uint8Array(w * h)
  for (const rings of polygons) {
    let minY = Infinity,
      maxY = -Infinity
    for (const ring of rings)
      for (const [, y] of ring) {
        minY = Math.min(minY, y)
        maxY = Math.max(maxY, y)
      }
    const r0 = Math.max(0, Math.floor((grid.origin[1] - maxY) / cellM)),
      r1 = Math.min(h - 1, Math.ceil((grid.origin[1] - minY) / cellM))
    for (let r = r0; r <= r1; r++) {
      const y = grid.origin[1] - r * cellM
      const xs: number[] = []
      for (const ring of rings)
        for (let k = 1; k < ring.length; k++) {
          const [ax, ay] = ring[k - 1],
            [bx, by] = ring[k]
          if (ay > y !== by > y) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay))
        }
      xs.sort((p, q) => p - q)
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil((xs[k] - grid.origin[0]) / cellM)),
          c1 = Math.min(w - 1, Math.floor((xs[k + 1] - grid.origin[0]) / cellM))
        for (let c = c0; c <= c1; c++) mask[r * w + c] ^= 1
      }
    }
  }
  return mask
}

/** A seeded uniform generator (mulberry32), so every run of the bench perturbs the same way. */
export function random(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Spatially correlated DEM error: white Gaussian noise smoothed by a (2r+1)² box twice, scaled to
 * a standard deviation of `sigmaM`. With r = 2 the error is correlated over about 5 m.
 */
export function correlatedNoise(w: number, h: number, sigmaM: number, r: number, rand: () => number): Float64Array {
  let a: Float64Array = new Float64Array(w * h)
  for (let i = 0; i < a.length; i += 2) {
    const u = Math.max(1e-12, rand()),
      v = rand()
    const m = Math.sqrt(-2 * Math.log(u))
    a[i] = m * Math.cos(2 * Math.PI * v)
    if (i + 1 < a.length) a[i + 1] = m * Math.sin(2 * Math.PI * v)
  }
  for (let pass = 0; pass < 2; pass++) {
    const g = { origin: [0, 0] as XY, cellM: 1, width: w, height: h, values: a }
    a = boxMean(g, r)
  }
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * a[i]
  const k = sigmaM / Math.sqrt(s / a.length)
  for (let i = 0; i < a.length; i++) a[i] *= k
  return a
}

/**
 * Area under the ROC curve of `score` for telling `truth` cells from the rest, over cells where
 * `use` is set and the score is finite; higher scores are taken as more likely true (negate a
 * score where low means wet). Ties count a half.
 */
export function rocAuc(score: ArrayLike<number>, truth: Uint8Array, use: Uint8Array): number {
  const pos: number[] = [],
    neg: number[] = []
  for (let i = 0; i < truth.length; i++) {
    if (!use[i] || !Number.isFinite(score[i])) continue
    ;(truth[i] ? pos : neg).push(score[i])
  }
  if (!pos.length || !neg.length) return NaN
  const p = Float64Array.from(pos).sort(),
    q = Float64Array.from(neg).sort()
  let below = 0,
    equal = 0,
    j = 0,
    total = 0
  for (let i = 0; i < p.length; i++) {
    if (i && p[i] === p[i - 1]) {
      total += below + equal / 2
      continue
    }
    while (j < q.length && q[j] < p[i]) j++
    below = j
    let k = j
    while (k < q.length && q[k] === p[i]) k++
    equal = k - j
    total += below + equal / 2
  }
  return total / (p.length * q.length)
}

/** Recall, precision and Matthews correlation of `predicted` against `truth` where `use` is set. */
export function confusion(predicted: (i: number) => boolean, truth: Uint8Array, use: Uint8Array) {
  let tp = 0,
    fp = 0,
    fn = 0,
    tn = 0
  for (let i = 0; i < truth.length; i++) {
    if (!use[i]) continue
    const p = predicted(i)
    if (p && truth[i]) tp++
    else if (p) fp++
    else if (truth[i]) fn++
    else tn++
  }
  const mcc = (tp * tn - fp * fn) / Math.sqrt((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn) || 1)
  return {
    recall: tp / (tp + fn || 1),
    precision: tp / (tp + fp || 1),
    mcc,
    predictedShare: (tp + fp) / (tp + fp + fn + tn || 1),
  }
}
