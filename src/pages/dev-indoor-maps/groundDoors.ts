/** The model's own doors brought down to the real ground, where that is under the model's floor. */
import heights from './door-heights.json'
import { FRAME, others, type DoorHeights } from './exteriorDoors'
import type { Shell } from './shellFaces'

/** The head of a door over its floor, where the glass over it starts. */
const HEAD = 2.4
/** A leaf's frame is this much wider than the leaf. */
const BESIDE = 0.12

const { leaves }: DoorHeights = heights
const parts = new Set([FRAME, ...others])

/** The same shell with each of those doors reaching down to its ground. The head stays, in line with the glass beside it,
 * but for a `whole` door, which the model has too high. */
export function leavesOnGround<T extends Shell>(shell: T): T {
  const { positions: p, colors, indices } = shell
  const positions = p.slice()
  for (let i = 0; i < indices.length; i += 3) {
    const k = [0, 1, 2].map((c) => 3 * indices[i + c])
    if (!parts.has((colors[k[0]] << 16) | (colors[k[0] + 1] << 8) | colors[k[0] + 2])) continue
    const own = leaves.find(({ at: [a, b, c, d], floor }) =>
      k.every(
        (v) =>
          p[v] > a - BESIDE &&
          p[v] < b + BESIDE &&
          p[v + 2] > c - BESIDE &&
          p[v + 2] < d + BESIDE &&
          p[v + 1] > floor - 0.1 &&
          p[v + 1] < floor + HEAD,
      ),
    )
    if (own)
      for (const v of k) positions[v + 1] = p[v + 1] + own.lift * (own.whole ? 1 : 1 - (p[v + 1] - own.floor) / HEAD)
  }
  return { ...shell, positions }
}
