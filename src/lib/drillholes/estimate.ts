/**
 * The chance of each grade between holes, by kriging: a picture for exploring, never a mineral resource.
 * Free of DOM access. Written from the rules in docs/drillhole-explorer.md ("Estimate between holes").
 */
import { pointAt, type PlacedHole, type Point } from './geometry'
import { samplesOf } from './grades'
import { withoutOverlaps } from './intervals'

/** Samples are averaged to equal lengths first, or a long sample would count no more than a short one. */
export const COMPOSITE_M = 2
/** A length less assayed than this is left out rather than filled. */
const LEAST_ASSAYED = 0.5
/** Few from any one hole, so a densely sampled hole does not speak for its neighbours. */
const MOST_PER_HOLE = 4
const MOST_SAMPLES = 24
const LEAST_HOLES = 2
/** The share of a grade's variation that two samples side by side already do not have in common. */
const NUGGET = 0.4
/** Metres at which samples tell next to nothing of each other. Fitting this and the nugget to each report did no better. */
const RANGE_M = 120
/** However many samples are near, some doubt is left. */
const LEAST_VARIANCE = 0.02
/** Chances from here are called likely. */
export const LIKELY = 0.5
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

/** Holes with each average as its rank among all of them, placed on a bell curve: a few rich samples then weigh no more than they should. */
interface Ranked {
  holes: readonly (CompositeHole & { scores: Float64Array })[]
  /** For each cut-off, where it falls on that curve. */
  cutoffs: readonly number[]
}

export interface GradeModel {
  /** Metres along each side of a cell. */
  cell: number
  /** For each cell with an estimate: east, up, south, then the chance of reaching each cut-off. */
  cells: Float32Array
  cutoffs: readonly number[]
}
/** Numbers for each cell of a model. */
export const strideOf = ({ cutoffs }: GradeModel) => 3 + cutoffs.length

export interface HoldOut {
  /** Valid composites, including those the remaining holes could not reach. */
  available: number
  /** Distinct hidden holes with a prediction and with at least one likely call. */
  testedHoles: number
  likelyHoles: number
  /** Measured lengths that the other holes gave an estimate for. */
  compared: number
  /** Of those, how many measure at least the cut-off, are likely to, and both. */
  measured: number
  estimated: number
  both: number
}

/** Fewer measured lengths than this say little about how good an estimate is. */
const LEAST_COMPARED = 50
/** A single hit (or a run in one hole) is too little evidence to give the body solid colour. */
export const LEAST_LIKELY = 10
export const isChecked = ({ compared, testedHoles }: HoldOut) => compared >= LEAST_COMPARED && testedHoles >= 2
/** Whether what is called likely was right at least half the time. Only then may it be drawn as solid. */
export const isBorneOut = (check: HoldOut) =>
  isChecked(check) && check.likelyHoles >= 2 && check.estimated >= LEAST_LIKELY && check.both * 2 >= check.estimated

/** Holes ready to estimate from: composited, and without copies of the same hole. */
export function compositeHoles(holes: readonly PlacedHole[], metal: number): CompositeHole[] {
  const seen = new Set<string>()
  return holes.flatMap((hole) => {
    const samples = withoutOverlaps(samplesOf(hole.assays, metal))
    const place = [...hole.top, ...hole.direction].map((part) => part.toFixed(3)).join()
    if (!samples.length || seen.has(place)) return []
    const values = composite(samples, hole.length)
    if (!values.some(Number.isFinite)) return []
    seen.add(place)
    return [{ id: hole.site.id, top: hole.top, direction: hole.direction, values }]
  })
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

function ranked(holes: readonly CompositeHole[], cutoffs: readonly number[]): Ranked {
  const sorted = Float64Array.from(holes.flatMap(({ values }) => [...values].filter((value) => value >= 0))).sort()
  const scores = new Map<number, number>()
  for (let from = 0; from < sorted.length; ) {
    let to = from
    while (sorted[to + 1] === sorted[from]) to++
    scores.set(sorted[from], bellAt(((from + to) / 2 + 0.5) / sorted.length))
    from = to + 1
  }
  return {
    holes: holes.map((hole) => ({ ...hole, scores: hole.values.map((value) => scores.get(value) ?? NaN) })),
    cutoffs: cutoffs.map((cutoff) => {
      const at = sorted.findIndex((value) => value >= cutoff)
      if (at < 0) return Infinity
      return at ? (scores.get(sorted[at - 1])! + scores.get(sorted[at])!) / 2 : -Infinity
    }),
  }
}

/** The share of a bell curve below a place on it (Abramowitz and Stegun 26.2.17). */
function shareBelow(at: number): number {
  if (!Number.isFinite(at)) return at > 0 ? 1 : 0
  const t = 1 / (1 + 0.2316419 * Math.abs(at))
  const tail =
    (Math.exp((-at * at) / 2) / Math.sqrt(2 * Math.PI)) *
    t *
    (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  return at > 0 ? 1 - tail : tail
}
/** The place on a bell curve with this share below it. */
function bellAt(share: number): number {
  let [low, high] = [-6, 6]
  for (let step = 0; step < 40; step++) {
    const middle = (low + high) / 2
    if (shareBelow(middle) < share) low = middle
    else high = middle
  }
  return (low + high) / 2
}

/** Reused for every point: the nearest samples found so far, nearest first, and the sums that weigh them. */
const near = {
  distance: new Float64Array(MOST_SAMPLES),
  score: new Float64Array(MOST_SAMPLES),
  x: new Float64Array(MOST_SAMPLES),
  y: new Float64Array(MOST_SAMPLES),
  z: new Float64Array(MOST_SAMPLES),
}
const FIELDS = [near.distance, near.score, near.x, near.y, near.z]
const factor = new Float64Array(MOST_SAMPLES * MOST_SAMPLES)
const alike = new Float64Array(MOST_SAMPLES)
const known = new Float64Array(MOST_SAMPLES)

/** How much two samples this far apart have in common, 0 to 1. */
const likeness = (metres: number) => (1 - NUGGET) * Math.exp((-3 * metres) / RANGE_M)

/**
 * The chance of reaching each cut-off at a point, into `chances`; false with fewer than two holes in reach.
 * Holes are straight, so each one's nearest samples are found from the point's foot on its line, not by searching.
 */
function chancesAt(
  { holes, cutoffs }: Ranked,
  east: number,
  up: number,
  south: number,
  reach: number,
  chances: number[],
): boolean {
  let found = 0
  let sources = 0
  for (const { top, direction, scores } of holes) {
    const x = east - top[0]
    const y = up - top[1]
    const z = south - top[2]
    const along = x * direction[0] + y * direction[1] + z * direction[2]
    const aside = Math.max(0, x * x + y * y + z * z - along * along)
    // A vertical direction still has a tiny horizontal cosine. Keep points on the boundary.
    const spare = reach * reach - aside + 1e-8
    if (spare < 0) continue
    const half = Math.sqrt(spare)
    const foot = along / COMPOSITE_M - 0.5
    const start = Math.round(foot)
    let taken = 0
    // Nearest first: the foot, then one step to each side of it in turn.
    const side = foot >= start ? 1 : -1
    for (let step = 0; taken < MOST_PER_HOLE; step++) {
      const offset = step % 2 ? side * ((step + 1) >> 1) : -side * (step >> 1)
      const at = start + offset
      const depth = (at + 0.5) * COMPOSITE_M
      const apart = depth - along
      if (Math.abs(apart) > half) {
        // The other side of the foot can be a step nearer still.
        if ((step >> 1) * COMPOSITE_M > half + COMPOSITE_M) break
        continue
      }
      const score = scores[at]
      if (score === undefined || Number.isNaN(score)) continue
      if (!taken++) sources++
      const distance = Math.sqrt(aside + apart * apart)
      if (found === MOST_SAMPLES && distance >= near.distance[found - 1]) continue
      let place = found < MOST_SAMPLES ? found++ : found - 1
      for (; place > 0 && near.distance[place - 1] > distance; place--)
        for (const field of FIELDS) field[place] = field[place - 1]
      near.distance[place] = distance
      near.score[place] = score
      near.x[place] = top[0] + direction[0] * depth
      near.y[place] = top[1] + direction[1] * depth
      near.z[place] = top[2] + direction[2] * depth
    }
  }
  if (sources < LEAST_HOLES) return false
  // Simple kriging by Cholesky: with L L' = the samples' likeness to each other, both the expected score and
  // what doubt is left come from solving L once for the likeness to the point and once for the scores.
  let expected = 0
  let variance = 1
  for (let row = 0; row < found; row++) {
    const start = row * MOST_SAMPLES
    let toPoint = likeness(near.distance[row])
    let score = near.score[row]
    let square = 1
    for (let column = 0; column < row; column++) {
      const other = column * MOST_SAMPLES
      const dx = near.x[row] - near.x[column]
      const dy = near.y[row] - near.y[column]
      const dz = near.z[row] - near.z[column]
      let sum = likeness(Math.sqrt(dx * dx + dy * dy + dz * dz))
      for (let k = 0; k < column; k++) sum -= factor[start + k] * factor[other + k]
      const part = sum / factor[other + column]
      factor[start + column] = part
      square -= part * part
      toPoint -= part * alike[column]
      score -= part * known[column]
    }
    const root = Math.sqrt(square)
    factor[start + row] = root
    alike[row] = toPoint / root
    known[row] = score / root
    expected += alike[row] * known[row]
    variance -= alike[row] * alike[row]
  }
  const spread = Math.sqrt(Math.max(variance, LEAST_VARIANCE))
  cutoffs.forEach((cutoff, which) => {
    chances[which] = 1 - shareBelow((cutoff - expected) / spread)
  })
  return true
}

/** The chance of reaching each cut-off at a point, or null with fewer than two holes in reach. */
export function chanceAt(
  holes: readonly CompositeHole[],
  [east, up, south]: Point,
  reach: number,
  cutoffs: readonly number[],
): number[] | null {
  const chances: number[] = []
  return chancesAt(ranked(holes, cutoffs), east, up, south, reach, chances) ? chances : null
}

/** Every cell within reach of two holes, as fine as `MOST_CELLS` allows. */
export function gradeModel(holes: readonly CompositeHole[], reach: number, cutoffs: readonly number[]): GradeModel {
  if (holes.length < LEAST_HOLES) return { cell: SMALLEST_CELL_M, cells: new Float32Array(), cutoffs }
  const all = ranked(holes, cutoffs)
  const finest = Math.max(SMALLEST_CELL_M, reach / 10)
  // The box round the holes is mostly out of reach, so a coarse pass measures what is in it.
  const rough = Math.max(finest, reach / 3)
  const first = fill(all, reach, rough)
  const cell = Math.max(finest, rough * Math.cbrt(first.length / (3 + cutoffs.length) / MOST_CELLS))
  return cell < rough ? { cell, cells: fill(all, reach, cell), cutoffs } : { cell: rough, cells: first, cutoffs }
}

function fill({ holes, cutoffs }: Ranked, reach: number, cell: number): Float32Array {
  const block = cell * BLOCK_CELLS
  // Blocks that two holes pass near; the rest hold nothing to estimate.
  const near = new Map<string, { corner: Point; holes: Set<Ranked['holes'][number]> }>()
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
  const chances: number[] = []
  for (const { corner, holes: around } of near.values()) {
    if (around.size < LEAST_HOLES) continue
    const some = { holes: [...around], cutoffs }
    for (let i = 0; i < BLOCK_CELLS ** 3; i++) {
      const east = corner[0] * block + ((i % BLOCK_CELLS) + 0.5) * cell
      const up = corner[1] * block + ((Math.floor(i / BLOCK_CELLS) % BLOCK_CELLS) + 0.5) * cell
      const south = corner[2] * block + (Math.floor(i / BLOCK_CELLS ** 2) + 0.5) * cell
      if (up > surface) continue
      if (chancesAt(some, east, up, south, reach, chances)) cells.push(east, up, south, ...chances)
    }
  }
  return Float32Array.from(cells)
}

/** Hides each hole in turn, asks the others what is likely in it, and counts how they agree at each cut-off. */
export function holdOut(holes: readonly CompositeHole[], reach: number, cutoffs: readonly number[]): HoldOut[] {
  return compareReaches(holes, [reach], cutoffs)[0]
}

/** Refitting the rank transform is independent of the search distance. Do it once per fold. */
export function compareReaches(
  holes: readonly CompositeHole[],
  reaches: readonly number[],
  cutoffs: readonly number[],
): HoldOut[][] {
  const all = reaches.map(() =>
    cutoffs.map(() => ({
      available: 0,
      testedHoles: 0,
      likelyHoles: 0,
      compared: 0,
      measured: 0,
      estimated: 0,
      both: 0,
    })),
  )
  const chances: number[] = []
  for (const hole of holes) {
    // Both the normal scores and the position of each cut-off depend on the grade distribution.
    // Leaving a hole out of only the neighbourhood would still train both on the hidden values.
    const others = holes.filter((other) => other !== hole)
    const training = others.length >= LEAST_HOLES ? ranked(others, cutoffs) : null
    reaches.forEach((reach, r) => {
      const results = all[r]
      const called = cutoffs.map(() => false)
      let tested = false
      hole.values.forEach((value, at) => {
        if (!(value >= 0)) return
        for (const result of results) result.available++
        if (!training) return
        const [east, up, south] = pointAt(hole, (at + 0.5) * COMPOSITE_M)
        if (!chancesAt(training, east, up, south, reach, chances)) return
        tested = true
        cutoffs.forEach((cutoff, which) => {
          const result = results[which]
          const likely = chances[which] >= LIKELY
          result.compared++
          if (value >= cutoff) result.measured++
          if (likely) {
            called[which] = true
            result.estimated++
            if (value >= cutoff) result.both++
          }
        })
      })
      results.forEach((result, which) => {
        if (tested) result.testedHoles++
        if (called[which]) result.likelyHoles++
      })
    })
  }
  return all
}
