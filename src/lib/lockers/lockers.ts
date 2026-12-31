/**
 * The one way to put a row of lockers in a scene: the line it stands on, a place in front of it and its foot give its
 * faces (docs/lockers.md). What is not said is as usual for steel lockers, or follows from the line's length. No DOM
 * and no map: each scene draws the faces its own way. The plan's two axes can run either way round.
 */
import { standOn, type Side, type Stand, type StandFace } from '../standing'

export interface LockerBank extends Stand {
  /** Doors along it. Without it, as many of the usual width as fit best. */
  across?: number
  /** Doors over each other. */
  tiers?: number
  depth?: number
  height?: number
  /** How wide the uprights between two doors are. */
  upright?: number
  /** The side of each door that opens: towards the line's start or its end. `none` leaves the latches out. */
  latch?: 'start' | 'end' | 'none'
}
export type LockerPart = 'case' | 'door' | 'latch'
export type LockerFace = StandFace<LockerPart>

/** Steel lockers are sold 12 inches wide, 12 deep and 72 high. */
export const LOCKER = { width: 0.305, depth: 0.305, height: 1.83, tiers: 2, upright: 0.045 } as const
/** Over the top doors and under the lowest, and between two doors over each other. */
const [RIM, SEAM] = [0.03, 0.006]
/** How far a door stands out of the case, and a latch out of its door. */
const PROUD = 0.012
/** A latch and how far it is from the edge of its door, for a door of the usual size. */
const [WIDE, HIGH, EDGE] = [0.07, 0.15, 0.015]

/** How many doors a bank has along it. */
export const lockersAcross = ({ line: [a, b], across }: Pick<LockerBank, 'line' | 'across'>) =>
  across ?? Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / LOCKER.width))

/**
 * Its faces, without its underside: 10 triangles, and 20 for each door with its latch, or 4 for each when it is `plain`,
 * with nothing on their edges.
 */
export function lockerFaces(bank: LockerBank, plain = false): LockerFace[] {
  const { latch = 'start' } = bank
  const { depth, height, tiers, upright } = { ...LOCKER, ...bank }
  const { length, block, faces } = standOn<LockerPart>(bank, depth)
  const thin: readonly Side[] = plain ? ['front'] : ['front', 'top', 'start', 'end', 'bottom']
  const count = lockersAcross(bank)
  const pitch = length / count
  const rise = (height - 2 * RIM) / tiers
  const case_ = depth - PROUD
  block('case', [0, length], [0, case_], [0, height], ['front', 'top', 'start', 'end', 'back'])
  for (let i = 0; i < count; i++)
    for (let k = 0; k < tiers; k++) {
      const [s0, s1] = [i * pitch + upright / 2, (i + 1) * pitch - upright / 2]
      const [h0, h1] = [RIM + k * rise + SEAM / 2, RIM + (k + 1) * rise - SEAM / 2]
      block('door', [s0, s1], [case_, depth], [h0, h1], thin)
      if (latch === 'none') continue
      const size = Math.min(1, (s1 - s0) / (3 * WIDE), (h1 - h0) / (2 * HIGH))
      const from = latch === 'end' ? s1 - (EDGE + WIDE) * size : s0 + EDGE * size
      const middle = (h0 + h1) / 2
      block(
        'latch',
        [from, from + WIDE * size],
        [depth, depth + PROUD / 2],
        [middle - (HIGH / 2) * size, middle + (HIGH / 2) * size],
        thin,
      )
    }
  return faces
}
