import type { Landing, TreeCase } from '../trees/replay'

export type Position = [number, number]

export interface Movement {
  type: 'travel_empty' | 'travel_loaded'
  path: Position[]
  elevations_m: number[]
  start_s: number
  end_s: number
  max_grade_pct: number
}

export interface TerrainRun {
  site: Landing
  x: number
  y: number
  landing_m: number
  dem_distance_m: number
  flat_travel_s: number
  dem_travel_s: number
  max_grade_pct: number
  traces: Movement[]
}

export interface TerrainData {
  /** The north-west corner and a row-major square of 1 m BC Albers cells. */
  crop: { x: number; y: number; n: number; z: number[] }
  cells: NonNullable<TreeCase['cells']>
  runs: TerrainRun[]
}

/** The model records elevations at path vertices. Retain every sample in travel order. */
export function elevationProfile({ path, elevations_m }: Movement) {
  let distance = 0
  return path.map(([x, y], i) => {
    if (i) distance += Math.hypot(x - path[i - 1][0], y - path[i - 1][1])
    return { distance, elevation: elevations_m[i] }
  })
}

/** Outbound and return legs often tie. Start with the earlier leg. */
export function steepestLeg(traces: Movement[]) {
  return traces.reduce((peak, leg, i) => (leg.max_grade_pct > traces[peak].max_grade_pct ? i : peak), 0)
}
