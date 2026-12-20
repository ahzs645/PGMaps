/**
 * Grid operations the floodplain delineation (`vca.ts`) is built from: slope, distance to the nearest
 * marked cell, accumulated cost distance, inverse-distance interpolation, 3 × 3 focal filters,
 * connected patches and burning lines and polygons onto a grid. Written for PGMaps from the methods
 * terra documents (terrain, distance, costDist, interpIDW, focal, patches, rasterize); terra itself
 * is GPL and was not read. A grid is row-major from its top-left cell, square cells of `cell` metres,
 * NaN for a missing value. DOM and network free.
 */

/** A mask cell with no value (terra's NA in a 0 / 1 raster). */
export const NA = 255

export interface GridShape {
  width: number
  height: number
  /** Cell size in metres (square cells). */
  cell: number
}

/**
 * Percent slope by Horn's 3 × 3 method (terra::terrain's 8-neighbour slope), as tan(slope) × 100.
 * Edge cells, and any cell with a missing neighbour, have no slope (NaN).
 */
export function slopePercent(dem: ArrayLike<number>, { width, height, cell }: GridShape): Float64Array {
  const out = new Float64Array(width * height).fill(NaN)
  for (let r = 1; r < height - 1; r++) {
    for (let c = 1; c < width - 1; c++) {
      const i = r * width + c
      const a = dem[i - width - 1],
        b = dem[i - width],
        cc = dem[i - width + 1]
      const d = dem[i - 1],
        f = dem[i + 1]
      const g = dem[i + width - 1],
        h = dem[i + width],
        k = dem[i + width + 1]
      const dzdx = (cc + 2 * f + k - (a + 2 * d + g)) / (8 * cell)
      const dzdy = (g + 2 * h + k - (a + 2 * b + cc)) / (8 * cell)
      const s = Math.sqrt(dzdx * dzdx + dzdy * dzdy) * 100
      if (Number.isFinite(s)) out[i] = s
    }
  }
  return out
}

/** One dimension of Felzenszwalb and Huttenlocher's exact squared distance transform. */
function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0
  v[0] = 0
  z[0] = -Infinity
  z[1] = Infinity
  for (let q = 1; q < n; q++) {
    if (f[q] === Infinity) continue
    if (f[v[k]] === Infinity) {
      v[k] = q
      continue
    }
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
    while (s <= z[k]) {
      k--
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
    }
    k++
    v[k] = q
    z[k] = s
    z[k + 1] = Infinity
  }
  k = 0
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++
    const dq = q - v[k]
    d[q] = f[v[k]] === Infinity ? Infinity : dq * dq + f[v[k]]
  }
}

/**
 * Straight-line distance in metres from each cell centre to the nearest marked cell's centre
 * (terra::distance on a raster that is NA off the marked cells). Marked cells are 0; Infinity where
 * nothing is marked.
 */
export function distanceToMarked(marked: ArrayLike<number>, { width, height, cell }: GridShape): Float64Array {
  const n = Math.max(width, height)
  const f = new Float64Array(n),
    d = new Float64Array(n),
    z = new Float64Array(n + 1)
  const v = new Int32Array(n)
  const sq = new Float64Array(width * height)
  for (let i = 0; i < sq.length; i++) sq[i] = marked[i] ? 0 : Infinity
  for (let c = 0; c < width; c++) {
    for (let r = 0; r < height; r++) f[r] = sq[r * width + c]
    edt1d(f, height, d, v, z)
    for (let r = 0; r < height; r++) sq[r * width + c] = d[r]
  }
  for (let r = 0; r < height; r++) {
    const row = r * width
    for (let c = 0; c < width; c++) f[c] = sq[row + c]
    edt1d(f, width, d, v, z)
    for (let c = 0; c < width; c++) sq[row + c] = Math.sqrt(d[c]) * cell
  }
  return sq
}

/** A binary min-heap of (cost, cell) pairs for the cost distance. */
class CostHeap {
  private costs: number[] = []
  private cells: number[] = []
  get size() {
    return this.costs.length
  }
  push(cost: number, cellIndex: number) {
    const costs = this.costs,
      cells = this.cells
    let i = costs.length
    costs.push(cost)
    cells.push(cellIndex)
    while (i > 0) {
      const p = (i - 1) >> 1
      if (costs[p] <= cost) break
      costs[i] = costs[p]
      cells[i] = cells[p]
      i = p
    }
    costs[i] = cost
    cells[i] = cellIndex
  }
  /** Removes the cheapest entry; read it first with `topCost` and `topCell`. */
  pop() {
    const costs = this.costs,
      cells = this.cells
    const lastCost = costs.pop()!
    const lastCell = cells.pop()!
    const n = costs.length
    if (n === 0) return
    let i = 0
    for (;;) {
      let child = 2 * i + 1
      if (child >= n) break
      if (child + 1 < n && costs[child + 1] < costs[child]) child++
      if (costs[child] >= lastCost) break
      costs[i] = costs[child]
      cells[i] = cells[child]
      i = child
    }
    costs[i] = lastCost
    cells[i] = lastCell
  }
  topCost() {
    return this.costs[0]
  }
  topCell() {
    return this.cells[0]
  }
}

/**
 * Accumulated cost from the nearest source over the 8-neighbour grid (terra::costDist): a step
 * between two cells costs the mean of their frictions times the distance between their centres
 * (one cell, or √2 cells on a diagonal). Sources cost 0. NaN friction is impassable and stays NaN,
 * as does a cell no source reaches.
 */
export function costDistance(
  friction: ArrayLike<number>,
  sources: ArrayLike<number>,
  { width, height, cell }: GridShape,
): Float64Array {
  const n = width * height
  const out = new Float64Array(n).fill(Infinity)
  const heap = new CostHeap()
  for (let i = 0; i < n; i++)
    if (sources[i]) {
      out[i] = 0
      heap.push(0, i)
    }
  const diagonal = Math.SQRT2 * cell
  const done = new Uint8Array(n)
  while (heap.size) {
    const cost = heap.topCost()
    const i = heap.topCell()
    heap.pop()
    if (done[i]) continue
    done[i] = 1
    const r = (i / width) | 0
    const c = i - r * width
    const fi = sources[i] ? 0 : friction[i]
    for (let dr = -1; dr <= 1; dr++) {
      const rr = r + dr
      if (rr < 0 || rr >= height) continue
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue
        const cc = c + dc
        if (cc < 0 || cc >= width) continue
        const j = rr * width + cc
        if (done[j]) continue
        const fj = sources[j] ? 0 : friction[j]
        if (!Number.isFinite(fj)) continue
        const next = cost + ((fi + fj) / 2) * (dr && dc ? diagonal : cell)
        if (next < out[j]) {
          out[j] = next
          heap.push(next, j)
        }
      }
    }
  }
  for (let i = 0; i < n; i++) if (out[i] === Infinity) out[i] = NaN
  return out
}

/**
 * Inverse-distance weighting (terra::interpIDW with `maxPoints = Inf`): each target cell takes the
 * weighted mean of the points within `radius` metres of its centre, weight 1 / d^power; a point on
 * the centre gives its own value. NaN where no point is in reach or the cell is not a target.
 * Points are (column, row) cell centres with a value.
 */
export function inverseDistance(
  points: { col: number; row: number; value: number }[],
  targets: ArrayLike<number>,
  { width, height, cell }: GridShape,
  radius: number,
  power = 2,
): Float64Array {
  const out = new Float64Array(width * height).fill(NaN)
  const reach = radius / cell
  const bucket = Math.max(1, Math.ceil(reach))
  const bw = Math.ceil(width / bucket),
    bh = Math.ceil(height / bucket)
  const buckets: number[][] = Array.from({ length: bw * bh }, () => [])
  points.forEach((p, k) => buckets[Math.floor(p.row / bucket) * bw + Math.floor(p.col / bucket)].push(k))
  const r2 = reach * reach
  for (let r = 0; r < height; r++) {
    const br = Math.floor(r / bucket)
    for (let c = 0; c < width; c++) {
      const i = r * width + c
      if (!targets[i]) continue
      const bc = Math.floor(c / bucket)
      let sw = 0,
        sv = 0,
        exact = NaN
      for (let y = Math.max(0, br - 1); y <= Math.min(bh - 1, br + 1) && Number.isNaN(exact); y++)
        for (let x = Math.max(0, bc - 1); x <= Math.min(bw - 1, bc + 1); x++) {
          for (const k of buckets[y * bw + x]) {
            const p = points[k]
            const d2 = (p.col - c) ** 2 + (p.row - r) ** 2
            if (d2 > r2) continue
            if (d2 === 0) {
              exact = p.value
              break
            }
            const w = 1 / Math.pow(Math.sqrt(d2) * cell, power)
            sw += w
            sv += w * p.value
          }
          if (!Number.isNaN(exact)) break
        }
      out[i] = !Number.isNaN(exact) ? exact : sw > 0 ? sv / sw : NaN
    }
  }
  return out
}

export type FocalFun = 'max' | 'min' | 'modal'

/**
 * A 3 × 3 focal filter over a 0 / 1 / `NA` mask with missing values ignored (terra::focal,
 * `na.rm = TRUE`): cells beyond the edge count as missing, and a window with nothing in it is `NA`.
 * `modal` breaks a tie towards 0.
 */
export function focal3(mask: Uint8Array, { width, height }: Pick<GridShape, 'width' | 'height'>, fun: FocalFun) {
  const out = new Uint8Array(width * height)
  for (let r = 0; r < height; r++)
    for (let c = 0; c < width; c++) {
      let ones = 0,
        zeros = 0
      for (let dr = -1; dr <= 1; dr++) {
        const rr = r + dr
        if (rr < 0 || rr >= height) continue
        for (let dc = -1; dc <= 1; dc++) {
          const cc = c + dc
          if (cc < 0 || cc >= width) continue
          const v = mask[rr * width + cc]
          if (v === 1) ones++
          else if (v === 0) zeros++
        }
      }
      const i = r * width + c
      if (!ones && !zeros) out[i] = NA
      else if (fun === 'max') out[i] = ones ? 1 : 0
      else if (fun === 'min') out[i] = zeros ? 0 : 1
      else out[i] = ones > zeros ? 1 : 0
    }
  return out
}

/**
 * Connected patches of the cells where `inPatch` is true (terra::patches), 8- or 4-connected.
 * Returns each cell's patch number (0 outside every patch, patches from 1) and each patch's cell count.
 */
export function labelPatches(
  inPatch: (i: number) => boolean,
  { width, height }: Pick<GridShape, 'width' | 'height'>,
  directions: 4 | 8 = 8,
): { labels: Int32Array; sizes: number[] } {
  const labels = new Int32Array(width * height)
  const sizes = [0]
  const stack: number[] = []
  for (let start = 0; start < labels.length; start++) {
    if (labels[start] || !inPatch(start)) continue
    const id = sizes.length
    let count = 0
    labels[start] = id
    stack.push(start)
    while (stack.length) {
      const i = stack.pop()!
      count++
      const r = (i / width) | 0
      const c = i - r * width
      for (let dr = -1; dr <= 1; dr++) {
        const rr = r + dr
        if (rr < 0 || rr >= height) continue
        for (let dc = -1; dc <= 1; dc++) {
          if ((!dr && !dc) || (directions === 4 && dr && dc)) continue
          const cc = c + dc
          if (cc < 0 || cc >= width) continue
          const j = rr * width + cc
          if (!labels[j] && inPatch(j)) {
            labels[j] = id
            stack.push(j)
          }
        }
      }
    }
    sizes.push(count)
  }
  return { labels, sizes }
}

export * from './burn'
