/**
 * The lawn west of the Teaching Laboratory (08). The building's model goes on with Floor 2 as paving over the lawn, the
 * walk and the steps there. Nothing of it stands outside: the survey and the photographs have open ground, half a metre
 * to a metre and a half higher. This takes the paving off and closes the building's walls behind it down to the ground.
 * `docs/indoor-maps.md` says what it is from.
 */
import type { Shell } from './shellFaces'

/** The paving's height in metres above Floor 1, and its colour in `prepare-exterior.py`. */
const DECK = 4.4
const PAVING = 0xd5dedf
const WALL = 0x758c9c
/** What the paving over the lawn lies in, on the drawing's plan: west, east, north and south. */
const AREA = [-37, -15, -147, -107]
/** Metres off the paving's edge that a wall may stand and still belong to it. */
const NEAR = 0.05

type Spot = [x: number, z: number]
type Side = [Spot, Spot]

const between = ([[ax, az], [bx, bz]]: Side): Spot => [(ax + bx) / 2, (az + bz) / 2]
function away([x, z]: Spot, [[ax, az], [bx, bz]]: Side) {
  const [dx, dz] = [bx - ax, bz - az]
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
  return Math.hypot(ax + t * dx - x, az + t * dz - z)
}

/** The main building's drawing with open ground west of 08. */
export function withLawn<T extends Shell>(shell: T): T {
  const { positions: p, colors, indices, common, solidEnd, hidden = 0 } = shell
  const spots = (i: number) => [0, 1, 2].map((k) => p.subarray(3 * indices[i + k], 3 * indices[i + k] + 3))
  const paved = new Set<number>()
  const edges = new Map<string, Side>()
  for (let i = 0; i < indices.length; i += 3) {
    const at = 3 * indices[i]
    if (((colors[at] << 16) | (colors[at + 1] << 8) | colors[at + 2]) !== PAVING) continue
    const corners = spots(i)
    if (corners.some(([, y]) => Math.abs(y - DECK) > 0.01)) continue
    const [x, z] = [0, 2].map((axis) => corners.reduce((sum, corner) => sum + corner[axis], 0) / 3)
    if (x < AREA[0] || x > AREA[1] || z < AREA[2] || z > AREA[3]) continue
    paved.add(i)
    // A side that two of its triangles share is not on its edge.
    for (const k of [0, 1, 2]) {
      const [a, b] = [corners[k], corners[(k + 1) % 3]].map(([u, , w]): Spot => [u, w])
      const key = [a.join(), b.join()].sort().join(' ')
      if (!edges.delete(key)) edges.set(key, [a, b])
    }
  }
  const rim = [...edges.values()]

  const kept: number[][] = [[], [], [], []]
  const feet = new Map<string, Side>()
  for (let i = 0; i < indices.length; i += 3) {
    if (paved.has(i)) continue
    let part = i < hidden ? 0 : i < common ? 1 : i < solidEnd ? 2 : 3
    const corners = spots(i)
    const heights = corners.map(([, y]) => y)
    const [low, high] = [Math.min(...heights), Math.max(...heights)]
    // The walls under the paving's edge, and the building's own that stand on it.
    const under = low === 0 && Math.abs(high - DECK) < 0.01
    if (under || (Math.abs(low - DECK) < 0.01 && high > DECK + 1)) {
      const ends = [...new Map(corners.map(([x, , z]) => [`${x},${z}`, [x, z] as Spot])).values()]
      if (ends.length === 2) {
        const side = ends as Side
        if (
          rim.some((edge) => (under ? side.every((end) => away(end, edge) < NEAR) : away(between(side), edge) < NEAR))
        ) {
          if (under) continue
          // The ground is higher than Floor 2 here, and covers the foot of these.
          part = 1
          feet.set(ends.map(String).sort().join(' '), side)
        }
      }
    }
    kept[part].push(indices[i], indices[i + 1], indices[i + 2])
  }

  const count = p.length / 3
  const positions = new Float32Array(p.length + 12 * feet.size)
  const tints = new Uint8Array(positions.length)
  positions.set(p)
  tints.set(colors)
  for (const [n, [[ax, az], [bx, bz]]] of [...feet.values()].entries()) {
    const first = count + 4 * n
    positions.set([ax, 0, az, bx, 0, bz, bx, DECK, bz, ax, DECK, az], 3 * first)
    for (const k of [0, 1, 2, 3]) tints.set([WALL >> 16, (WALL >> 8) & 255, WALL & 255], 3 * (first + k))
    kept[1].push(first, first + 1, first + 2, first, first + 2, first + 3)
  }
  const [a, b, c] = kept.map(({ length }) => length)
  return {
    ...shell,
    positions,
    colors: tints,
    indices: new Uint32Array(kept.flat()),
    common: a + b,
    solidEnd: a + b + c,
    ...(shell.hidden === undefined ? {} : { hidden: a }),
  }
}
