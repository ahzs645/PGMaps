import {
  cellCentre,
  cellRowCol,
  cloneSurfaceGrid,
  D8_COL as D_COL,
  D8_ROW as D_ROW,
  gridCellIndex,
  neighbourCells,
  type GridTiles,
  type SurfaceGrid,
  type ToLonLat,
} from './surfaceGrid'
import { parseDepressionPolicy, type DepressionPolicy } from './drainagePolicies'
/** Distances from the outlet (0) up the path, and the elevation at each. */
export interface PathProfile {
  distanceM: number[]
  elevationM: number[]
}

/**
 * The grid a D8 direction array lies on: a dense grid needs only its width; a tiled grid (see
 * `GridTiles`) its height and tiles as well. Every routine here takes either; on a tiled grid the
 * stored cells are scanned in the full grid's row-major order, so results match a dense run.
 */
export type FlowGrid = Pick<SurfaceGrid, 'width' | 'cellM'> & { height?: number; tiles?: GridTiles }
/** Flow terminates here: an edge/no-data outlet, or a retained interior sink. */
export const OUTLET = -1
/** The cell itself is missing. */
export const MISSING = -2

/** Binary min-heap of cell indices keyed by elevation, in typed arrays. */
class CellHeap {
  keys: Float64Array
  cells: Int32Array
  size = 0
  constructor(capacity: number) {
    this.keys = new Float64Array(capacity)
    this.cells = new Int32Array(capacity)
  }
  push(cell: number, key: number) {
    let i = this.size++
    const keys = this.keys,
      cells = this.cells
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (keys[parent] <= key) break
      keys[i] = keys[parent]
      cells[i] = cells[parent]
      i = parent
    }
    keys[i] = key
    cells[i] = cell
  }
  /** Removes the lowest cell; read `topKey` first if its key is needed. */
  pop(): number {
    const keys = this.keys,
      cells = this.cells,
      top = cells[0],
      n = --this.size
    if (n > 0) {
      const key = keys[n],
        cell = cells[n]
      let i = 0
      for (;;) {
        let child = 2 * i + 1
        if (child >= n) break
        if (child + 1 < n && keys[child + 1] < keys[child]) child++
        if (keys[child] >= key) break
        keys[i] = keys[child]
        cells[i] = cells[child]
        i = child
      }
      keys[i] = key
      cells[i] = cell
    }
    return top
  }
  get topKey() {
    return this.keys[0]
  }
}

export interface FilledSurface {
  filled: SurfaceGrid
  /** Filled − original, ≥ 0; NaN where the cell is missing. Shows where water would pond. */
  depth: Float64Array
}

/**
 * Priority-Flood+ε (Barnes, Lehman & Mulla 2014): flood inwards from the outlets — the grid edge
 * and every cell next to a missing one — raising each depression to its spill level plus `epsilon`
 * per cell, so every filled cell has a strictly lower neighbour and D8 never stalls on a flat.
 * Raised cells go through a plain FIFO rather than the heap, which is what keeps it near O(n).
 */
export function fillDepressions(grid: SurfaceGrid, { epsilon = 1e-5 }: { epsilon?: number } = {}): FilledSurface {
  const { width: w, height: h } = grid
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    w < 1 ||
    h < 1 ||
    (grid.tiles ? grid.values.length !== grid.tiles.rowBase[grid.tiles.down] : grid.values.length !== w * h)
  )
    throw Error('The drainage surface must have positive integer dimensions and one elevation per cell.')
  if (!Number.isFinite(epsilon) || epsilon < 0) throw Error('The drainage epsilon must be finite and nonnegative.')
  const n = grid.values.length,
    z = new Float64Array(grid.values),
    closed = new Uint8Array(n)
  const heap = new CellHeap(n),
    pit = new Int32Array(n)
  let pitHead = 0,
    pitTail = 0
  const nb = new Int32Array(8)
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(z[i])) {
      z[i] = NaN
      closed[i] = 1
      continue
    }
    neighbourCells(grid, i, nb)
    let seed = false
    for (let k = 0; !seed && k < 8; k++) if (nb[k] < 0 || !Number.isFinite(z[nb[k]])) seed = true
    if (seed) {
      closed[i] = 1
      heap.push(i, z[i])
    }
  }
  while (pitHead < pitTail || heap.size) {
    let c: number
    if (pitHead < pitTail) {
      c = pit[pitHead++]
      if (pitHead === pitTail) pitHead = pitTail = 0
    } else c = heap.pop()
    const zc = z[c]
    neighbourCells(grid, c, nb)
    for (let k = 0; k < 8; k++) {
      const j = nb[k]
      if (j < 0 || closed[j]) continue
      closed[j] = 1
      if (z[j] <= zc + epsilon) {
        z[j] = zc + epsilon
        pit[pitTail++] = j
      } else heap.push(j, z[j])
    }
  }
  const depth = new Float64Array(n)
  for (let i = 0; i < n; i++) depth[i] = z[i] - grid.values[i]
  return { filled: cloneSurfaceGrid(grid, z), depth }
}

/**
 * D8: each cell drains to the neighbour with the steepest drop per distance (diagonals at √2 cell).
 * {@link OUTLET} where no neighbour is lower — on a filled surface, only cells on the grid edge or
 * beside missing data — and {@link MISSING} for missing cells.
 */
export function flowDirections(filled: SurfaceGrid): Int8Array {
  const z = filled.values,
    n = z.length
  const dirs = new Int8Array(n),
    nb = new Int32Array(8)
  for (let i = 0; i < n; i++) {
    const zi = z[i]
    if (!Number.isFinite(zi)) {
      dirs[i] = MISSING
      continue
    }
    neighbourCells(filled, i, nb)
    let best = 0,
      dir = OUTLET
    for (let k = 0; k < 8; k++) {
      if (nb[k] < 0) continue
      const zj = z[nb[k]]
      if (!Number.isFinite(zj)) continue
      const drop = (zi - zj) * (k & 1 ? Math.SQRT1_2 : 1)
      if (drop > best) {
        best = drop
        dir = k
      }
    }
    dirs[i] = dir
  }
  return dirs
}

export interface ConditioningDiagnostics {
  policy: DepressionPolicy
  /** Cells below their physical spill level, independent of the routing policy. */
  potentialDepressionCells: number
  /** Cells raised for routing; the full-fill policy also raises otherwise level cells by epsilon. */
  filledCells: number
  maxAppliedFillDepthM: number
  /** Depression cells left below their spill level by the selected policy. */
  retainedDepressionCells: number
  /** Terminal cells away from grid/no-data edges; includes unresolved closed flats. */
  interiorSinkCells: number
}

const openScratch = new Int32Array(8)
/** On the grid's edge (or the edge of its held tiles) or next to a missing cell. */
export function isOpenCell(grid: SurfaceGrid, i: number): boolean {
  neighbourCells(grid, i, openScratch)
  for (let k = 0; k < 8; k++) if (openScratch[k] < 0 || !Number.isFinite(grid.values[openScratch[k]])) return true
  return false
}

/** Route equal-height cells toward existing lower exits, without changing elevations or opening closed flats. */
function routeDrainingFlats(grid: SurfaceGrid, dirs: Int8Array): void {
  const z = grid.values
  const queue = new Int32Array(z.length),
    reached = new Uint8Array(z.length),
    nb = new Int32Array(8)
  let head = 0,
    tail = 0
  for (let i = 0; i < z.length; i++) {
    if (dirs[i] === MISSING || (dirs[i] < 0 && !isOpenCell(grid, i))) continue
    reached[i] = 1
    queue[tail++] = i
  }
  while (head < tail) {
    const i = queue[head++]
    neighbourCells(grid, i, nb)
    for (let k = 0; k < 8; k++) {
      const j = nb[k]
      if (j < 0) continue
      if (reached[j] || dirs[j] !== OUTLET || z[j] !== z[i]) continue
      reached[j] = 1
      dirs[j] = (k + 4) % 8
      queue[tail++] = j
    }
  }
}

/**
 * Separate physical spill-depth evidence from the elevations used for D8 routing.
 * Depth-limited filling accepts an entire 8-connected positive-depth depression only when its
 * maximum required fill is within the cap. Deeper connected depressions remain untouched.
 * Accepted basins route over exactly level spill surfaces; no epsilon can exceed the cap or
 * create an uphill escape from a retained basin. Nested connected depressions are conservative:
 * a deep cell retains the whole connected component. A zero cap is identical to preservation.
 */
export function conditionDrainageSurface(grid: SurfaceGrid, policyValue?: DepressionPolicy, epsilon?: number) {
  const policy = parseDepressionPolicy(policyValue)
  const potential = fillDepressions(grid, { epsilon: 0 })
  let surface = grid
  if (policy.mode === 'fill-all') surface = fillDepressions(grid, { epsilon }).filled
  else if (policy.mode === 'depth-limited' && policy.maxDepthM > 0) {
    const values = new Float64Array(grid.values),
      visited = new Uint8Array(values.length)
    const queue = new Int32Array(values.length),
      nb = new Int32Array(8)
    for (let start = 0; start < values.length; start++) {
      if (visited[start] || !(potential.depth[start] > 0)) continue
      let head = 0,
        tail = 1,
        maxDepth = 0
      queue[0] = start
      visited[start] = 1
      while (head < tail) {
        const i = queue[head++]
        maxDepth = Math.max(maxDepth, potential.depth[i])
        neighbourCells(grid, i, nb)
        for (let k = 0; k < 8; k++) {
          const j = nb[k]
          if (j < 0 || visited[j] || !(potential.depth[j] > 0)) continue
          visited[j] = 1
          queue[tail++] = j
        }
      }
      if (maxDepth <= policy.maxDepthM)
        for (let q = 0; q < tail; q++) values[queue[q]] = potential.filled.values[queue[q]]
    }
    surface = cloneSurfaceGrid(grid, values)
  }
  const directions = flowDirections(surface)
  if (policy.mode !== 'fill-all') routeDrainingFlats(surface, directions)
  const diagnostics: ConditioningDiagnostics = {
    policy,
    potentialDepressionCells: 0,
    filledCells: 0,
    maxAppliedFillDepthM: 0,
    retainedDepressionCells: 0,
    interiorSinkCells: 0,
  }
  for (let i = 0; i < grid.values.length; i++) {
    if (!Number.isFinite(grid.values[i])) continue
    const applied = surface.values[i] - grid.values[i],
      physical = potential.depth[i]
    if (physical > 0) diagnostics.potentialDepressionCells++
    if (applied > 0) {
      diagnostics.filledCells++
      diagnostics.maxAppliedFillDepthM = Math.max(diagnostics.maxAppliedFillDepthM, applied)
    }
    if (physical > applied) diagnostics.retainedDepressionCells++
    if (directions[i] === OUTLET && !isOpenCell(grid, i)) diagnostics.interiorSinkCells++
  }
  return { surface, depth: potential.depth, directions, diagnostics }
}

/** Downstream cell of `i`, or −1 at an outlet or a missing cell. A number is a dense grid's width. */
export function downstream(dirs: Int8Array, grid: number | Omit<FlowGrid, 'cellM'>, i: number): number {
  const k = dirs[i]
  if (k < 0) return -1
  if (typeof grid === 'number') return i + D_ROW[k] * grid + D_COL[k]
  if (!grid.tiles) return i + D_ROW[k] * grid.width + D_COL[k]
  const [row, col] = cellRowCol(grid, i)
  return gridCellIndex(grid as SurfaceGrid, row + D_ROW[k], col + D_COL[k])
}

/** The downstream cell of every cell (−1 at outlets and missing cells): one lookup per cell for the walks below. */
export function downstreamCells(dirs: Int8Array, grid: Omit<FlowGrid, 'cellM'>): Int32Array {
  const n = dirs.length,
    next = new Int32Array(n)
  if (grid.tiles) for (let i = 0; i < n; i++) next[i] = downstream(dirs, grid, i)
  else {
    const w = grid.width
    for (let i = 0; i < n; i++) {
      const k = dirs[i]
      next[i] = k < 0 ? -1 : i + D_ROW[k] * w + D_COL[k]
    }
  }
  return next
}

/** Contributing area in m² of every cell, itself included; 0 for missing cells. */
export function flowAccumulation(
  dirs: Int8Array,
  grid: FlowGrid,
  next: Int32Array = downstreamCells(dirs, grid),
): Float64Array {
  const n = dirs.length,
    area = grid.cellM * grid.cellM
  const acc = new Float64Array(n),
    inflow = new Uint8Array(n),
    queue = new Int32Array(n)
  for (let i = 0; i < n; i++) {
    if (dirs[i] === MISSING) continue
    acc[i] = area
    const j = next[i]
    if (j >= 0) inflow[j]++
  }
  let head = 0,
    tail = 0
  for (let i = 0; i < n; i++) if (dirs[i] !== MISSING && !inflow[i]) queue[tail++] = i
  while (head < tail) {
    const i = queue[head++],
      j = next[i]
    if (j < 0) continue
    acc[j] += acc[i]
    if (!--inflow[j]) queue[tail++] = j
  }
  return acc
}

export interface StreamProperties {
  id: string
  /** Contributing area at the segment's downstream end, hectares. */
  areaHa: number
  lengthM: number
  /**
   * Contributing area over the longest flow path, in cells across, at the segment's own last
   * cell (before the confluence it ends on): about 1 for sheet flow down a smooth slope, which D8
   * routes in parallel one-cell strips, and larger where flow converges in a hollow or gully.
   */
  widthCells: number
  /** The segment's own contributing area, before the confluence it ends on, over the stream threshold. */
  thresholdRatio: number
}

/** Longest upstream flow path to each cell, including the cell itself, m. */
export function longestFlowPath(
  dirs: Int8Array,
  grid: FlowGrid,
  next: Int32Array = downstreamCells(dirs, grid),
): Float64Array {
  const n = dirs.length
  const length = new Float64Array(n),
    inflow = new Uint8Array(n),
    queue = new Int32Array(n)
  for (let i = 0; i < n; i++) {
    if (dirs[i] === MISSING) continue
    length[i] = grid.cellM
    const j = next[i]
    if (j >= 0) inflow[j]++
  }
  let head = 0,
    tail = 0
  for (let i = 0; i < n; i++) if (dirs[i] !== MISSING && !inflow[i]) queue[tail++] = i
  while (head < tail) {
    const i = queue[head++],
      j = next[i]
    if (j < 0) continue
    length[j] = Math.max(length[j], length[i] + (dirs[i] & 1 ? grid.cellM * Math.SQRT2 : grid.cellM))
    if (!--inflow[j]) queue[tail++] = j
  }
  return length
}

/**
 * The longest flow path up from `outlet`, as distances from the outlet and the elevations of
 * `values` along it: at each cell the upstream neighbour (one that drains to it) with the longest
 * path is followed, the first in neighbour order on a tie. `lengths` is `longestFlowPath`.
 * Neighbours only through `neighbourCells`, so a tiled grid walks as a dense one.
 */
export function flowPathProfile(
  grid: SurfaceGrid,
  next: Int32Array,
  lengths: Float64Array,
  values: ArrayLike<number>,
  outlet: number,
): PathProfile {
  const distanceM = [0],
    elevationM = [values[outlet]],
    nb = new Int32Array(8)
  for (let i = outlet, steps = 0; steps < next.length; steps++) {
    neighbourCells(grid, i, nb)
    let up = -1
    for (let k = 0; k < 8; k++) {
      const j = nb[k]
      if (j >= 0 && next[j] === i && Number.isFinite(values[j]) && (up < 0 || lengths[j] > lengths[up])) up = j
    }
    if (up < 0) break
    const [ux, uy] = cellCentre(grid, up),
      [x, y] = cellCentre(grid, i)
    distanceM.push(distanceM[distanceM.length - 1] + Math.hypot(ux - x, uy - y))
    elevationM.push(values[up])
    i = up
  }
  return { distanceM, elevationM }
}
export type StreamCollection = GeoJSON.FeatureCollection<GeoJSON.LineString, StreamProperties>

interface StreamSegment {
  cells: number[]
  lengthM: number
  /** The last cell is a confluence, whose area includes the other branches. */
  endsAtConfluence: boolean
}

/** Cell paths of stream segments, split at confluences, heads shorter than `minLengthM` dropped. */
function streamSegments(
  acc: Float64Array,
  dirs: Int8Array,
  grid: SurfaceGrid,
  thresholdM2: number,
  minLengthM: number,
  next: Int32Array,
): StreamSegment[] {
  const n = acc.length
  const inflow = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    if (!(acc[i] >= thresholdM2)) continue
    const j = next[i]
    if (j >= 0) inflow[j]++
  }
  const segments: StreamSegment[] = []
  for (let start = 0; start < n; start++) {
    if (!(acc[start] >= thresholdM2) || inflow[start] === 1) continue
    const cells = [start]
    let lengthM = 0,
      i = start
    for (;;) {
      const j = next[i]
      if (j < 0) break
      lengthM += dirs[i] & 1 ? grid.cellM * Math.SQRT2 : grid.cellM
      cells.push(j)
      if (inflow[j] !== 1) break
      i = j
    }
    if (cells.length < 2) continue
    const head = inflow[start] === 0,
      endsAtConfluence = inflow[cells[cells.length - 1]] > 1
    if (head && endsAtConfluence && lengthM < minLengthM) continue
    segments.push({ cells, lengthM, endsAtConfluence })
  }
  return segments
}

/**
 * Stream lines where the contributing area reaches `thresholdM2`, in lon/lat, one feature per
 * reach between heads, confluences and outlets. First-order reaches shorter than `minLengthM`
 * that end at a confluence are dropped as stubs.
 */
export function extractStreams(
  acc: Float64Array,
  dirs: Int8Array,
  grid: SurfaceGrid,
  toLonLat: ToLonLat,
  {
    thresholdM2,
    minLengthM = 5 * grid.cellM,
    idPrefix = 'stream',
    next = downstreamCells(dirs, grid),
  }: { thresholdM2: number; minLengthM?: number; idPrefix?: string; next?: Int32Array },
): StreamCollection {
  const flowPath = longestFlowPath(dirs, grid, next)
  return {
    type: 'FeatureCollection',
    features: streamSegments(acc, dirs, grid, thresholdM2, minLengthM, next).map((segment, index) => {
      const end = segment.cells[segment.cells.length - 1]
      // Measure the reach by its own flow: a strip that runs into a ditch is not as large as the ditch.
      const own = segment.endsAtConfluence ? segment.cells[segment.cells.length - 2] : end
      return {
        type: 'Feature',
        properties: {
          id: `${idPrefix}-${index + 1}`,
          areaHa: acc[end] / 10_000,
          lengthM: segment.lengthM,
          widthCells: acc[own] / (grid.cellM * Math.max(grid.cellM, flowPath[own])),
          thresholdRatio: acc[own] / thresholdM2,
        },
        geometry: { type: 'LineString', coordinates: segment.cells.map((i) => toLonLat(cellCentre(grid, i))) },
      }
    }),
  }
}

/** Condition and route a shared ground or design grid without drawing or loading terrain. */
export function routeSurface(grid: SurfaceGrid, policy?: DepressionPolicy, epsilon?: number) {
  const conditioned = conditionDrainageSurface(grid, policy, epsilon)
  const { directions } = conditioned
  const next = downstreamCells(directions, grid)
  return { ...conditioned, next, accumulation: flowAccumulation(directions, grid, next) }
}
