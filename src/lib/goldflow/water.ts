/**
 * Steady water in each reach. Depth is Manning's normal depth for a rectangular channel (USGS OFR 92-290), and the
 * bed shear is the section's mean boundary stress. No backwater, floodplain or spill, so a flood that would leave the
 * banks reads too deep. Written from goldflow's docs/TRANSPORT.md (see `network.ts`). Free of DOM access.
 */
import type { Network } from './network'

export const WATER_DENSITY = 1000
export const GRAVITY = 9.81
/** Kinematic viscosity of water near 20 °C, m²/s. */
export const VISCOSITY = 1e-6

/** One value a reach, in the network's order. */
export interface Flow {
  /** Discharge at the outlet, m³/s. */
  discharge: number
  /** Metres. */
  depth: Float64Array
  /** m/s. */
  speed: Float64Array
  /** Pa. */
  shear: Float64Array
  /** Worked out between the flows of a solver's table, not solved for this one. */
  filled?: true
}

/** Normal depth in a rectangular channel, metres. */
export function normalDepth(discharge: number, width: number, slope: number, manning: number): number {
  if (!(discharge > 0)) return 0
  const carried = (depth: number) => {
    const area = width * depth
    return (area * (area / (width + 2 * depth)) ** (2 / 3) * Math.sqrt(slope)) / manning
  }
  let low = 0
  let high = 1
  while (carried(high) < discharge && high < 1e6) high *= 2
  // Halving reaches the limit of a double well before this.
  for (let step = 0; step < 100 && high - low > 1e-13 * high; step++) {
    const middle = (low + high) / 2
    if (carried(middle) < discharge) low = middle
    else high = middle
  }
  return (low + high) / 2
}

export function normalFlow({ reaches }: Network, discharge: number, roughness = 1): Flow {
  const depth = new Float64Array(reaches.length)
  const speed = new Float64Array(reaches.length)
  const shear = new Float64Array(reaches.length)
  reaches.forEach(({ width, slope, manning, share }, index) => {
    const here = discharge * share
    const deep = normalDepth(here, width, slope, manning * roughness)
    if (!deep) return
    const area = width * deep
    depth[index] = deep
    speed[index] = here / area
    shear[index] = WATER_DENSITY * GRAVITY * (area / (width + 2 * deep)) * slope
  })
  return { discharge, depth, speed, shear }
}

/**
 * Water for a discharge a solver's table lacks. Between two of its flows each value follows a power of the discharge,
 * reach by reach. Past either end the nearest flow is scaled as Manning's normal flow would change.
 */
export function flowBetween(
  table: ReadonlyMap<number, Flow>,
  network: Network,
  discharge: number,
  roughness = 1,
): Flow {
  const exact = table.get(discharge)
  if (exact) return exact
  const known = [...table.keys()].sort((a, b) => a - b)
  if (!known.length) return normalFlow(network, discharge, roughness)
  // -1 past the highest, which `at` reads as the last.
  const above = known.findIndex((each) => each > discharge)
  if (above > 0 && known[above - 1] > 0) {
    const [low, high] = [table.get(known[above - 1])!, table.get(known[above])!]
    const share = Math.log(discharge / low.discharge) / Math.log(high.discharge / low.discharge)
    const mix = (a: Float64Array, b: Float64Array) =>
      a.map((value, reach) =>
        value > 0 && b[reach] > 0 ? value * (b[reach] / value) ** share : value + (b[reach] - value) * share,
      )
    return {
      discharge,
      depth: mix(low.depth, high.depth),
      speed: mix(low.speed, high.speed),
      shear: mix(low.shear, high.shear),
      filled: true,
    }
  }
  const nearest = table.get(known.at(above)!)!
  const [here, there] = [discharge, nearest.discharge].map((each) => normalFlow(network, each, roughness))
  const scaled = (field: 'depth' | 'speed' | 'shear') =>
    nearest[field].map((value, reach) =>
      there[field][reach] > 0 ? (value * here[field][reach]) / there[field][reach] : 0,
    )
  return { discharge, depth: scaled('depth'), speed: scaled('speed'), shear: scaled('shear'), filled: true }
}

/** The mean of a value along the main creek, each reach counting by its length. */
export function meanAlong({ stem, reaches, length }: Network, values: Float64Array): number {
  return stem.reduce((sum, reach) => sum + values[reach] * reaches[reach].length, 0) / length
}
