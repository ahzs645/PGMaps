/**
 * Adapted from SamG-Coder/DemoForest1 at d696024ecf8f7afdeece94eab2344f978f11f950,
 * src/math.js (hash, noise) and scenes/refined/crowns.js (separate).
 * Copyright (c) 2026 SamG-Coder and contributors, MIT.
 * See public/licenses/treegen/DemoForest1-LICENSE.txt.
 */
import { seededRandom } from '../seededRandom'

function hash(i: number, j: number, seed: number) {
  let n = Math.imul(i, 0x1f123bb5) ^ Math.imul(j, 0x5f356495) ^ Math.imul(seed, 0x6c8e9cf5)
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return (n ^ (n >>> 16)) >>> 0
}

function smooth(t: number) {
  return t * t * (3 - 2 * t)
}

function mix(a: number, b: number, t: number) {
  return a + (b - a) * t
}

/** Smooth 0–1 field anchored to the ground in metres. The default scale is
 * the gap field from DemoForest1's cohorts. Use a different seed for each
 * independent influence on a site's suitability. */
export function patchValue(x: number, z: number, seed: number, period = 13): number {
  if (!(period > 0 && Number.isFinite(period))) throw new RangeError('Patch spacing must be positive and finite')
  const u = x / period
  const v = z / period
  const i = Math.floor(u)
  const j = Math.floor(v)
  const a = smooth(u - i)
  const b = smooth(v - j)
  const first = mix(hash(i, j, seed), hash(i + 1, j, seed), a)
  const next = mix(hash(i, j + 1, seed), hash(i + 1, j + 1, seed), a)
  return mix(first, next, b) / 4294967296
}

type Placement = {
  readonly p: readonly [number, number, number]
  readonly size: number
  readonly yaw: number
  /** Density at which this placement first appears, if the scene offers thinning. */
  readonly rank?: number
}

const reach = 35

/**
 * Choose among equivalent model seeds for one recipe. Returns zero-based indices
 * in input order. Run once on the complete group before splitting detail levels.
 * Earlier ranks keep their choices when a denser stand fills in. Ties use input
 * order. Positions, sizes and orientations stay fixed.
 */
export function patchVariants(plants: readonly Placement[], count: number, seed: number): number[] {
  if (!Number.isSafeInteger(count) || count < 1) throw new RangeError('A recipe needs at least one model')
  const choices = new Array<number>(plants.length).fill(0)
  if (count === 1 || !plants.length) return choices

  const order = Array.from(plants.keys())
  if (plants.some((p) => p.rank !== undefined)) {
    order.sort((a, b) => (plants[a].rank ?? 0) - (plants[b].rank ?? 0))
  }
  // A cell spans the search radius. Only its eight neighbours can contribute
  // across the edges, even on a long strip or at negative coordinates.
  const rows = new Map<number, Map<number, number[]>>()
  const cost = new Float64Array(count)
  // Dense groups can visit each neighbour hundreds of times. Keep the values
  // together and evaluate the yaw difference as a dot product inside the loop.
  const xs = new Float64Array(plants.length)
  const zs = new Float64Array(plants.length)
  const sizes = new Float64Array(plants.length)
  const cos = new Float64Array(plants.length)
  const sin = new Float64Array(plants.length)
  for (const i of order) {
    const { p, size, yaw } = plants[i]
    const [x, , z] = p
    xs[i] = x
    zs[i] = z
    sizes[i] = size
    cos[i] = Math.cos(yaw)
    sin[i] = Math.sin(yaw)
    const ix = Math.floor(x / reach)
    const iz = Math.floor(z / reach)
    // The recipe's seeds have equal standing. DemoForest1's age preference
    // applies to its age-specific meshes only. Break ties by site, so filtering
    // other placements cannot advance this one's random stream.
    const random = seededRandom(hash(Math.round(x * 1000), Math.round(z * 1000), seed + 718))
    for (let v = 0; v < count; v++) cost[v] = random() * 0.16
    for (let dz = -1; dz <= 1; dz++) {
      const row = rows.get(iz + dz)
      if (!row) continue
      for (let dx = -1; dx <= 1; dx++) {
        const nearby = row.get(ix + dx)
        if (!nearby) continue
        for (const j of nearby) {
          const d2 = (x - xs[j]) ** 2 + (z - zs[j]) ** 2
          if (d2 > reach * reach) continue
          const similarity = Math.min(size / sizes[j], sizes[j] / size)
          const facing = 0.67 + 0.33 * (cos[i] * cos[j] + sin[i] * sin[j])
          cost[choices[j]] += (facing * (0.42 + 0.58 * similarity) * 186) / (d2 + 5)
        }
      }
    }
    let best = 0
    for (let v = 1; v < count; v++) if (cost[v] < cost[best]) best = v
    choices[i] = best
    let row = rows.get(iz)
    if (!row) {
      row = new Map()
      rows.set(iz, row)
    }
    const cell = row.get(ix)
    if (cell) cell.push(i)
    else row.set(ix, [i])
  }
  return choices
}
