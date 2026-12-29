/**
 * How one grain settles, starts to move and travels. Free of DOM access.
 *
 * - Fall speed: Ferguson and Church (2004), doi:10.1306/051204740933, with C1 = 18 and C2 = 1.
 * - Threshold of motion: Soulsby and Whitehouse (1997).
 * - Suspension or bedload: the Rouse number, split at 2.5.
 * - Bedload speed: van Rijn (1984) saltation, doi:10.1061/(ASCE)0733-9429(1984)110:10(1431).
 *
 * The shape multiplier, the suspended speed, the bedload cap and every rate of stopping and restarting are goldflow's
 * uncalibrated assumptions (its docs/TRANSPORT.md). Written from that document, not from its code (see `network.ts`).
 */
import { GRAVITY, VISCOSITY, WATER_DENSITY, type Flow } from './water'

export interface GrainKind {
  /** kg/m³: 19,320 is pure gold. */
  density: number
  /** 0 to 1, multiplying the fall speed: 1 is a sphere. */
  shape: number
  /** Kinematic viscosity of the water it is in, m²/s. `VISCOSITY` when not given (`temperature.ts`). */
  viscosity?: number
}

const KARMAN = 0.4
const SUSPENDED_ROUSE = 2.5

const excess = (density: number) => density / WATER_DENSITY - 1

/** Fall speed in still water, m/s. `size` is the diameter in metres. */
export function fallSpeed(size: number, { density, shape, viscosity = VISCOSITY }: GrainKind): number {
  const pull = excess(density) * GRAVITY
  return (shape * pull * size * size) / (18 * viscosity + Math.sqrt(0.75 * pull * size ** 3))
}

/** The bed shear at which a grain starts to move, Pa. */
export function criticalShear(size: number, { density, viscosity = VISCOSITY }: GrainKind): number {
  const scaled = size * ((excess(density) * GRAVITY) / viscosity ** 2) ** (1 / 3)
  const shields = 0.3 / (1 + 1.2 * scaled) + 0.055 * (1 - Math.exp(-0.02 * scaled))
  return shields * (density - WATER_DENSITY) * GRAVITY * size
}

export interface Motion {
  mobile: boolean
  suspended: boolean
  /** m/s downstream while moving. */
  speed: number
  /** Shear over the threshold. */
  ratio: number
  /** Chance a second of coming to rest, before the trap's factor. */
  stop: number
}

const STILL: Motion = { mobile: false, suspended: false, speed: 0, ratio: 0, stop: 0 }

/** One size of grain in one reach's water. */
export function motionIn(size: number, kind: GrainKind, depth: number, speed: number, shear: number): Motion {
  const ratio = shear / criticalShear(size, kind)
  if (!(ratio > 1) || !(depth > 0) || !(speed > 0)) return { ...STILL, ratio: ratio > 0 ? ratio : 0 }
  const stage = ratio - 1
  const rouse = fallSpeed(size, kind) / (KARMAN * Math.max(1e-12, Math.sqrt(shear / WATER_DENSITY)))
  const suspended = rouse <= SUSPENDED_ROUSE
  const bedload = Math.min(0.75 * speed, 1.5 * Math.sqrt(excess(kind.density) * GRAVITY * size) * stage ** 0.6)
  return {
    mobile: true,
    suspended,
    speed: suspended ? speed / (1 + 0.1 * rouse) : bedload,
    ratio,
    stop: (0.012 * Math.min(rouse / SUSPENDED_ROUSE, 1)) / Math.sqrt(1 + stage),
  }
}

/** Every size in every reach: `motions[size][reach]`. */
export function motionsIn(sizes: readonly number[], kind: GrainKind, { depth, speed, shear }: Flow): Motion[][] {
  return sizes.map((size) => Array.from(depth, (deep, reach) => motionIn(size, kind, deep, speed[reach], shear[reach])))
}

/** Chance a second that an exposed grain moves again, before any trap. */
export const restartRate = ({ mobile, ratio }: Motion) => (mobile ? 0.06 * Math.min(ratio - 1, 10) : 0)
/** The same for a trapped grain, which needs four times the threshold. */
export const trappedRestartRate = ({ mobile, ratio }: Motion) =>
  mobile ? 0.002 * Math.min(Math.max(ratio - 4, 0), 10) : 0
