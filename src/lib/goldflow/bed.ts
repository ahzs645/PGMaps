/**
 * What a gravel bed does to a grain that lands on it: how deep the flood stirs the gravel, whether the grain falls
 * between the stones, and whether a crack in the rock holds it. Free of DOM access.
 *
 * - Stirring: an exponential depth whose mean grows with the Shields stress, with the gradual start of Wilcock and
 *   others (1996), doi:10.1029/96WR01628.
 * - Falling between stones: the throat between three touching equal spheres.
 * - Cracks: free width, transmitted shear and the pivot angles of Buechel and others (2022), doi:10.1002/esp.5463.
 *
 * Written from goldflow's docs/BED_STORAGE.md, not from its code (see `network.ts`). None of it is calibrated.
 */
import type { Network } from './network'
import { GRAVITY, WATER_DENSITY } from './water'

const GRAVEL_DENSITY = 2650
/** Shields stress at which the gravel starts to stir, the span over which it comes in, and where growth is stopped. */
const STIR_FROM = 0.031
const STIR_SPAN = 0.004
export const STIR_CAP = 0.1

export const shieldsOf = (shear: number, stone: number) => shear / ((GRAVEL_DENSITY - WATER_DENSITY) * GRAVITY * stone)

/** Mean depth a flood stirs the gravel, metres. */
export function stirredDepth(shear: number, stone: number): number {
  const shields = shieldsOf(shear, stone)
  const onset = Math.min(1, Math.max(0, (shields - STIR_FROM) / STIR_SPAN))
  return (onset * Math.exp((1.52 * Math.min(shields, STIR_CAP)) / 0.045)) / 333
}

/** Chance that a grain landing on touching stones falls between them, every gap being open. */
export function gapChance(grain: number, stone: number): number {
  const ratio = grain / stone
  if (!(ratio < 2 / Math.sqrt(3) - 1)) return 0
  const triangle = Math.sqrt(3) / 4
  const radius = (1 + ratio) / 2
  // Stones grown by the grain's radius overlap along each side of the triangle.
  const lens = 2 * radius ** 2 * Math.acos(Math.min(1, 1 / (2 * radius))) - Math.sqrt(4 * radius ** 2 - 1) / 2
  return Math.max(0, 1 - ((Math.PI * radius ** 2) / 2 - 1.5 * lens) / triangle)
}

/** How far down one layer of touching stones is, metres. */
export const layerDepth = (stone: number) => Math.sqrt(2 / 3) * stone

/** Cracks in the rock under the gravel. Nobody has measured any at Wingdam: this is an experiment only. */
export interface RockSlots {
  /** Share of the bed that is open crack. */
  open: number
  /** Metres. */
  aperture: number
  depth: number
  /** Gravel over the rock at rest, metres. */
  mantle: number
  /** Share of the shear that reaches a grain in the crack. */
  shear: number
}

/** The mean of a value over `span` metres centred on each reach's middle, by the length of stem it covers. */
export function averageAlong({ stem, station, reaches, length }: Network, values: ArrayLike<number>, span: number) {
  const averaged = Float64Array.from(values)
  if (!(span > 0)) return averaged
  for (const index of stem) {
    const middle = station[index] + reaches[index].length / 2
    const [from, to] = [Math.max(0, middle - span / 2), Math.min(length, middle + span / 2)]
    let total = 0
    let covered = 0
    for (const other of stem) {
      const shared = Math.min(to, station[other] + reaches[other].length) - Math.max(from, station[other])
      if (shared <= 0) continue
      total += values[other] * shared
      covered += shared
    }
    averaged[index] = covered ? total / covered : values[index]
  }
  return averaged
}
