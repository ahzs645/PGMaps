/**
 * Grade between holes, by inverse distance: a picture for exploring, never a mineral resource.
 * Free of DOM access. Written from the rules in docs/drillhole-explorer.md ("Estimate between holes").
 */
import { pointAt, type PlacedHole, type Point } from './geometry'
import { samplesOf } from './grades'
import { withoutOverlaps } from './intervals'

/** Samples are averaged to equal lengths first, or a long sample would count no more than a short one. */
export const COMPOSITE_M = 2
/** A length less assayed than this is left out rather than filled. */
const LEAST_ASSAYED = 0.5
const POWER = 2
/** Few from any one hole, so a densely sampled hole does not speak for its neighbours. */
const MOST_PER_HOLE = 3
const MOST_SAMPLES = 12
const LEAST_HOLES = 2
/** The highest results are cut to this quantile, or one rich sample paints everything round it. */
const TOP_CUT = 0.98
const MOST_CELLS = 60_000
/** Cells along each side of the blocks that are searched or skipped together. */
const BLOCK_CELLS = 6
const SMALLEST_CELL_M = 2

export interface CompositeHole {
  id: string
  top: Point
  direction: Point
  /** One average for each `COMPOSITE_M` down the hole; NaN where too little was assayed. */
  values: Float64Array
}

export interface GradeModel {
  /** Metres along each side of a cell. */
  cell: number
  /** Four numbers for each cell with an estimate: east, up, south, parts per million. */
  cells: Float32Array
}

export interface HoldOut {
  /** Measured lengths that the other holes gave an estimate for. */
  compared: number
  /** Of those, how many measure at least the cut-off, are estimated at it, and both. */
  measured: number
  estimated: number
  both: number
}

/** Holes ready to estimate from: composited, top-cut, and without copies of the same hole. */
export function compositeHoles(holes: readonly PlacedHole[], metal: number): CompositeHole[] {
  const seen = new Set<string>()
  const composites = holes.flatMap((hole) => {
    const samples = withoutOverlaps(samplesOf(hole.assays, metal))
    const place = [...hole.top, ...hole.direction].map((part) => part.toFixed(3)).join()
    if (!samples.length || seen.has(place)) return []
    seen.add(place)
    return [{ id: hole.site.id, top: hole.top, direction: hole.direction, values: composite(samples, hole.length) }]
  })
  const sorted = composites.flatMap(({ values }) => [...values].filter((value) => value >= 0)).sort((a, b) => a - b)
  const most = sorted[Math.floor((sorted.length - 1) * TOP_CUT)] ?? 0
  // Where nearly nothing was detected the quantile is 0, and would cut away every result there is.
  if (most > 0) for (const { values } of composites) values.forEach((value, i) => value > most && (values[i] = most))
  return composites
}

function composite(samples: readonly { from: number; to: number; value: number }[], length: number): Float64Array {
  const metal = new Float64Array(Math.ceil(length / COMPOSITE_M))
  const assayed = new Float64Array(metal.length)
  for (const { from, to, value } of samples) {
    const last = Math.min(metal.length - 1, Math.floor(to / COMPOSITE_M))
    for (let index = Math.floor(from / COMPOSITE_M); index <= last; index++) {
      const shared = Math.min(to, (index + 1) * COMPOSITE_M) - Math.max(from, index * COMPOSITE_M)
      if (shared <= 0) continue
      metal[index] += shared * value
      assayed[index] += shared
    }
  }
  return metal.map((sum, index) => (assayed[index] >= LEAST_ASSAYED * COMPOSITE_M ? sum / assayed[index] : NaN))
}

/** Reused for every point: the nearest samples found so far, nearest first. */
const distances = new Float64Array(MOST_SAMPLES)
const grades = new Float64Array(MOST_SAMPLES)

/**
 * The estimate at a point, or NaN with fewer than two holes in reach. Holes are straight, so each
 * one's nearest samples are found from the point's foot on its line, not by searching.
 */
export function estimateAt(
  holes: readonly CompositeHole[],
  east: number,
  up: number,
  south: number,
  reach: number,
  without = -1,
): number {
  let found = 0
  let sources = 0
  for (let index = 0; index < holes.length; index++) {
    if (index === without) continue
    const { top, direction, values } = holes[index]
    const x = east - top[0]
    const y = up - top[1]
    const z = south - top[2]
    const along = x * direction[0] + y * direction[1] + z * direction[2]
    const aside = x * x + y * y + z * z - along * along
    const spare = reach * reach - aside
    if (spare <= 0) continue
    const half = Math.sqrt(spare)
    const foot = along / COMPOSITE_M - 0.5
    const start = Math.round(foot)
    let taken = 0
    // Nearest first: the foot, then one step to each side of it in turn.
    const side = foot >= start ? 1 : -1
    for (let step = 0; taken < MOST_PER_HOLE; step++) {
      const offset = step % 2 ? side * ((step + 1) >> 1) : -side * (step >> 1)
      const at = start + offset
      const apart = (at + 0.5) * COMPOSITE_M - along
      if (Math.abs(apart) > half) {
        // The other side of the foot can be a step nearer still.
        if ((step >> 1) * COMPOSITE_M > half + COMPOSITE_M) break
        continue
      }
      const value = values[at]
      if (!(value >= 0)) continue
      if (!taken++) sources++
      const square = aside + apart * apart
      if (found === MOST_SAMPLES && square >= distances[found - 1]) continue
      let place = found < MOST_SAMPLES ? found++ : found - 1
      for (; place > 0 && distances[place - 1] > square; place--) {
        distances[place] = distances[place - 1]
        grades[place] = grades[place - 1]
      }
      distances[place] = square
      grades[place] = value
    }
  }
  if (sources < LEAST_HOLES) return NaN
  let weights = 0
  let sum = 0
  for (let index = 0; index < found; index++) {
    // Half a length: a point on a sample takes that sample's grade without dividing by zero.
    const weight = Math.max(distances[index], (COMPOSITE_M / 2) ** 2) ** (-POWER / 2)
    weights += weight
    sum += weight * grades[index]
  }
  return sum / weights
}

/** Every cell within reach of two holes, as fine as `MOST_CELLS` allows. */
export function gradeModel(holes: readonly CompositeHole[], reach: number): GradeModel {
  if (holes.length < LEAST_HOLES) return { cell: SMALLEST_CELL_M, cells: new Float32Array() }
  const finest = Math.max(SMALLEST_CELL_M, reach / 10)
  // The box round the holes is mostly out of reach, so a coarse pass measures what is in it.
  const rough = fill(holes, reach, Math.max(finest, reach / 3))
  const cell = Math.max(finest, rough.cell * Math.cbrt(rough.cells.length / 4 / MOST_CELLS))
  return cell < rough.cell ? fill(holes, reach, cell) : rough
}

function fill(holes: readonly CompositeHole[], reach: number, cell: number): GradeModel {
  const block = cell * BLOCK_CELLS
  // Blocks that two holes pass near; the rest hold nothing to estimate.
  const near = new Map<string, { corner: Point; holes: Set<CompositeHole> }>()
  const margin = Math.ceil((reach + block) / block)
  for (const hole of holes) {
    const length = hole.values.length * COMPOSITE_M
    const steps = Math.ceil(length / block)
    for (let step = 0; step <= steps; step++) {
      const middle = pointAt(hole, (length * step) / steps).map((at) => Math.floor(at / block))
      for (let i = -margin; i <= margin; i++)
        for (let j = -margin; j <= margin; j++)
          for (let k = -margin; k <= margin; k++) {
            const corner = [middle[0] + i, middle[1] + j, middle[2] + k] as const
            const key = corner.join()
            const known = near.get(key)
            if (known) known.holes.add(hole)
            else near.set(key, { corner, holes: new Set([hole]) })
          }
    }
  }
  const surface = Math.max(...holes.map(({ top }) => top[1]))
  const cells: number[] = []
  for (const { corner, holes: around } of near.values()) {
    if (around.size < LEAST_HOLES) continue
    const some = [...around]
    for (let i = 0; i < BLOCK_CELLS ** 3; i++) {
      const east = corner[0] * block + ((i % BLOCK_CELLS) + 0.5) * cell
      const up = corner[1] * block + ((Math.floor(i / BLOCK_CELLS) % BLOCK_CELLS) + 0.5) * cell
      const south = corner[2] * block + (Math.floor(i / BLOCK_CELLS ** 2) + 0.5) * cell
      if (up > surface) continue
      const grade = estimateAt(some, east, up, south, reach)
      if (grade >= 0) cells.push(east, up, south, grade)
    }
  }
  return { cell, cells: Float32Array.from(cells) }
}

/** Hides each hole in turn, asks the others for its grades, and counts how they agree at each cut-off. */
export function holdOut(holes: readonly CompositeHole[], reach: number, cutoffs: readonly number[]): HoldOut[] {
  const results = cutoffs.map(() => ({ compared: 0, measured: 0, estimated: 0, both: 0 }))
  holes.forEach((hole, index) =>
    hole.values.forEach((value, at) => {
      if (!(value >= 0)) return
      const [east, up, south] = pointAt(hole, (at + 0.5) * COMPOSITE_M)
      const guess = estimateAt(holes, east, up, south, reach, index)
      if (!(guess >= 0)) return
      cutoffs.forEach((cutoff, which) => {
        const result = results[which]
        result.compared++
        if (value >= cutoff) result.measured++
        if (guess >= cutoff) result.estimated++
        if (value >= cutoff && guess >= cutoff) result.both++
      })
    }),
  )
  return results
}
