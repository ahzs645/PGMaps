/** The decks of the outdoor footbridges, for the slope of a walk that crosses one. */
import type { GroundHeight } from './campusGround'
import pieces from './outdoor-pieces.json'
import type { XY } from './solids'

/** From bank to bank, `width` over its rails. `rise` is how far the middle of the deck is over the line between its ends, in metres. */
export interface Bridge {
  id: string
  kind: 'long' | 'short'
  from: XY
  to: XY
  width: number
  rise: number
}
export const bridges = pieces.bridges as Bridge[]

/** Metres over the straight line between a bridge's ends, a share of the way along. */
export const arch = (rise: number, t: number) => 4 * rise * t * (1 - t)

const METRES = [65_600.33, 111_250]

/** The ground, with a bridge's deck in place of the hollow under it. */
export function overBridges(ground: GroundHeight): GroundHeight {
  return (at) => {
    for (const { from, to, width, rise } of bridges) {
      const [u, v] = [0, 1].map((axis) => (to[axis] - from[axis]) * METRES[axis])
      const [x, y] = [0, 1].map((axis) => (at[axis] - from[axis]) * METRES[axis])
      const run = Math.hypot(u, v)
      const t = (x * u + y * v) / run ** 2
      if (t < 0 || t > 1 || Math.abs(x * v - y * u) / run > width / 2) continue
      const [start, end] = [ground(from), ground(to)]
      if (start !== null && end !== null) return start + (end - start) * t + arch(rise, t)
    }
    return ground(at)
  }
}
