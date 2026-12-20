/**
 * Cumulative disturbance indicators adapted from disturbanceCastor's `distAnalysis`.
 *
 * Provenance: bcgov/disturbanceCastor `disturbanceCastor.R` at
 * d3201b5f95477b443885eaa39ae10e1feb58f270, Copyright 2023 Province of British Columbia, Apache-2.0
 * (see NOTICE.md). Translated from the R/SQL to TypeScript for PGMaps; the stochastic `distProcess`
 * event, the PostgreSQL critical-habitat clipping and the `patchAnalysis` stub are not ported.
 *
 * Upstream rules kept: a cell is a road while `elapsed - roadstatus < recovery` (roadtype 0 never
 * recovers); a cutblock cell has a block and a non-null age within the class's bounds; buffers are
 * Euclidean distances between cell centres to the nearest disturbed cell anywhere in the landscape
 * (RANN::nn2), the disturbed cell itself at distance 0 (`road50`, `c40r50` …); counts are cells
 * (`uniqueN(.I)`) by compartment and critical-habitat value, and cells with no critical-habitat value
 * are left out of every count. `c20r250/500/750` use `<` where every other buffer uses `<=`.
 * Documented differences are listed in `docs/forestry-castor.md` (**Disturbance indicators**).
 */
import { NearestSet } from './nearest'

export const DISTURBANCE_METRICS = [
  'cut20',
  'cut40',
  'cut80',
  'cut10_40',
  'road50',
  'road250',
  'road500',
  'road750',
  'c20r50',
  'c20r250',
  'c20r500',
  'c20r750',
  'c40r50',
  'c40r250',
  'c40r500',
  'c40r750',
  'c80r50',
  'c80r250',
  'c80r500',
  'c80r750',
  'c10_40r50',
  'c10_40r500',
] as const
export type DisturbanceMetric = (typeof DISTURBANCE_METRICS)[number]

/** One cell of the landscape; fields that do not change during a run. */
export interface DisturbanceCell {
  x?: number
  y?: number
  areaHa: number
  compartment: string
  /** Critical-habitat value; null leaves the cell out of every count (upstream NA). */
  habitat: string | null
  treed: boolean
  /** Upstream `blockid > 0`. */
  inBlock: boolean
  roadType: number | null
  roadStatus: number | null
  /** Upstream `perm_dist > 0`; counted only with `countPermanent`. */
  permanent: boolean
}

/** The landscape at one report time. */
export interface DisturbanceState {
  elapsedYears: number
  age: ReadonlyArray<number | null>
  /** Harvested by this run at or before this time; such a cell is in a block. */
  harvested?: ReadonlyArray<boolean>
}

export interface DisturbanceOptions {
  /** Years for a road to recover, upstream `recovery` (module default 40). */
  recoveryYears: number
  /** 'block-id': upstream `blockid > 0` or harvested; 'harvested': only cells this run harvested. */
  cutblockBasis: 'block-id' | 'harvested'
  /** Upstream selects permanent-disturbance cells but never counts them; true counts them as roads. */
  countPermanent: boolean
  /** Upstream uses `<` for c20r250–750; true uses `<=` like every other buffer. */
  consistentBuffers: boolean
}

export const DEFAULT_DISTURBANCE_OPTIONS: DisturbanceOptions = {
  recoveryYears: 40,
  cutblockBasis: 'block-id',
  countPermanent: false,
  consistentBuffers: false,
}

export interface DisturbanceGroup {
  compartment: string
  habitat: string
  /** Upstream `total_area`: treed cells. */
  totalCells: number
  totalHa: number
  cells: Record<DisturbanceMetric, number>
  ha: Record<DisturbanceMetric, number>
}

export interface DisturbanceAnalysis {
  elapsedYears: number
  groups: DisturbanceGroup[]
  /** Metres to the nearest road or cutblock up to 80 years (what upstream writes to `pixels.dist`). */
  distance: Float64Array
  /** Metres to the nearest unrecovered road (upstream `road_distance`, read by fireCastor). */
  roadDistance: Float64Array
}

const emptyCounts = () =>
  Object.fromEntries(DISTURBANCE_METRICS.map((metric) => [metric, 0])) as Record<DisturbanceMetric, number>

/** Whether a cell is an unrecovered road at `elapsed`, following the upstream SQL's NULL handling. */
export function isRoad(cell: DisturbanceCell, elapsed: number, options: DisturbanceOptions): boolean {
  if (options.countPermanent && cell.permanent) return true
  if (cell.roadType === 0) return true
  return cell.roadStatus !== null && elapsed - cell.roadStatus < options.recoveryYears
}

function distances(cells: readonly DisturbanceCell[], source: Uint8Array): Float64Array {
  const out = new Float64Array(cells.length).fill(Infinity)
  const xs: number[] = []
  const ys: number[] = []
  for (let i = 0; i < cells.length; i++)
    if (source[i]) {
      out[i] = 0
      xs.push(cells[i].x!)
      ys.push(cells[i].y!)
    }
  if (!xs.length) return out
  const nearest = new NearestSet(xs, ys)
  for (let i = 0; i < cells.length; i++) if (!source[i]) out[i] = nearest.distance(cells[i].x!, cells[i].y!)
  return out
}

/** Indicators for one report time. Throws when a cell lacks projected coordinates. */
export function analyseDisturbance(
  cells: readonly DisturbanceCell[],
  state: DisturbanceState,
  options: DisturbanceOptions = DEFAULT_DISTURBANCE_OPTIONS,
): DisturbanceAnalysis {
  const n = cells.length
  if (state.age.length !== n) throw new Error('Disturbance state and landscape differ in length.')
  if (cells.some((cell) => !Number.isFinite(cell.x) || !Number.isFinite(cell.y)))
    throw new Error('Disturbance buffers need projected x/y metres for every cell.')
  const t = state.elapsedYears
  const road = new Uint8Array(n)
  const block = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    road[i] = isRoad(cells[i], t, options) ? 1 : 0
    const harvested = state.harvested?.[i] ?? false
    block[i] = (options.cutblockBasis === 'block-id' ? cells[i].inBlock || harvested : harvested) ? 1 : 0
  }
  const cutIn = (i: number, low: number, high: number) => {
    const age = state.age[i]
    return block[i] === 1 && age !== null && age >= low && age <= high
  }
  const passes = { road: road, c20: new Uint8Array(n), c40: new Uint8Array(n), c80: new Uint8Array(n) }
  const c1040 = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    passes.c20[i] = road[i] || cutIn(i, 0, 20) ? 1 : 0
    passes.c40[i] = road[i] || cutIn(i, 0, 40) ? 1 : 0
    passes.c80[i] = road[i] || cutIn(i, 0, 80) ? 1 : 0
    c1040[i] = road[i] || cutIn(i, 10, 40) ? 1 : 0
  }
  const roadDistance = distances(cells, passes.road)
  const d20 = distances(cells, passes.c20)
  const d40 = distances(cells, passes.c40)
  const d80 = distances(cells, passes.c80)
  const d1040 = distances(cells, c1040)
  const within = (d: number, limit: number, strict = false) => (strict ? d < limit : d <= limit)
  const strict20 = !options.consistentBuffers

  const groups = new Map<string, DisturbanceGroup>()
  for (let i = 0; i < n; i++) {
    const cell = cells[i]
    if (cell.habitat === null) continue
    const key = `${cell.compartment}\u0000${cell.habitat}`
    let group = groups.get(key)
    if (!group) {
      group = {
        compartment: cell.compartment,
        habitat: cell.habitat,
        totalCells: 0,
        totalHa: 0,
        cells: emptyCounts(),
        ha: emptyCounts(),
      }
      groups.set(key, group)
    }
    if (cell.treed) {
      group.totalCells++
      group.totalHa += cell.areaHa
    }
    const hit: Record<DisturbanceMetric, boolean> = {
      cut20: cutIn(i, 0, 20),
      cut40: cutIn(i, 0, 40),
      cut80: cutIn(i, 0, 80),
      cut10_40: cutIn(i, 10, 40),
      road50: roadDistance[i] === 0,
      road250: within(roadDistance[i], 250),
      road500: within(roadDistance[i], 500),
      road750: within(roadDistance[i], 750),
      c20r50: d20[i] === 0,
      c20r250: within(d20[i], 250, strict20),
      c20r500: within(d20[i], 500, strict20),
      c20r750: within(d20[i], 750, strict20),
      c40r50: d40[i] === 0,
      c40r250: within(d40[i], 250),
      c40r500: within(d40[i], 500),
      c40r750: within(d40[i], 750),
      c80r50: d80[i] === 0,
      c80r250: within(d80[i], 250),
      c80r500: within(d80[i], 500),
      c80r750: within(d80[i], 750),
      c10_40r50: d1040[i] === 0,
      c10_40r500: within(d1040[i], 500),
    }
    for (const metric of DISTURBANCE_METRICS)
      if (hit[metric]) {
        group.cells[metric]++
        group.ha[metric] += cell.areaHa
      }
  }
  const sorted = [...groups.values()].sort(
    (a, b) => a.compartment.localeCompare(b.compartment) || a.habitat.localeCompare(b.habitat),
  )
  return { elapsedYears: t, groups: sorted, distance: d80, roadDistance }
}
