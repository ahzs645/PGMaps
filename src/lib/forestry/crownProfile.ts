import { assignCrownReturns } from './crownAssignment'
import type { Crown } from './forestScene'

import { bearing, reachAt } from './crownGeometry'
export { bearing, reachAt, type CrownProfile } from './crownGeometry'

/** Fit each bearing to nearby canopy, shrinking sparse sectors towards the fitted disk. */
export function fitProfile(tree: Crown, canopy: Int16Array, nearest: Uint8Array, size: number): Crown {
  const [east, north, base, h, width] = tree
  const x = east + (size - 1) / 2,
    y = north + (size - 1) / 2
  const limit = Math.floor(Math.min(6, h * 0.28) * 4)
  const support = new Float32Array(8 * (limit + 1))
  const threshold = Math.max(500, h * 30)
  for (let j = Math.max(0, Math.ceil(y - 6)); j <= Math.min(size - 1, y + 6); j++)
    for (let i = Math.max(0, Math.ceil(x - 6)); i <= Math.min(size - 1, x + 6); i++) {
      const d = (x - i) ** 2 + (y - j) ** 2
      const ring = Math.ceil(Math.sqrt(d) * 4)
      const k = j * size + i
      if (ring <= 4 || ring > limit || canopy[k] < 0) continue
      const value = canopy[k] <= threshold ? -1.5 : d > nearest[k] ? 0.25 : 1
      const a = bearing(i - x, j - y),
        lo = Math.floor(a)
      support[ring * 8 + (lo & 7)] += value * (1 - (a - lo))
      support[ring * 8 + ((lo + 1) & 7)] += value * (a - lo)
    }
  const reach = new Float32Array(8).fill(width / 2)
  for (let i = 0; i < 8; i++) {
    let best = -Infinity,
      score = 0
    for (let r = 4; r <= limit; r++) {
      score += support[r * 8 + i]
      const penalized = score - 0.15 * (r / 4 - width / 2) ** 2
      if (penalized > best) {
        reach[i] = r / 4
        best = penalized
      }
    }
  }
  return crownFromRadii(east, north, base, h, reach)
}

export function crownFromRadii(east: number, north: number, base: number, h: number, radii: ArrayLike<number>): Crown {
  // Integral of squared radius for linear interpolation across equal angular intervals.
  let meanSquare = 0
  for (let i = 0; i < 8; i++) meanSquare += (2 * radii[i] ** 2 + radii[i] * radii[(i + 1) & 7]) / 24
  const radius = Math.sqrt(meanSquare)
  const reach = Float32Array.from(radii, (r) => r / radius)
  return [east, north, base, h, radius * 2, { reach, branches: new Float32Array(24).fill(1), samples: 0 }]
}

/** Each echo can inform at most one crown. Do not infer a missing limb from an empty sector. */
export function fitBranches(
  trees: Crown[],
  points: Int16Array,
  size: number,
  method: 'spatial' | 'nearest' = 'nearest',
) {
  const assignment = assignCrownReturns(trees, points, size, method)
  const counts = new Uint32Array(trees.length * 24)
  const spread = new Float32Array(counts.length)
  for (let p = 0; p < points.length; p += 4) {
    const owner = assignment.owner[p / 4]
    if (owner < 0) continue
    const [east, north, , h, width, profile] = trees[owner]
    if (!profile) continue
    const dx = points[p] / 100 - east,
      dy = points[p + 1] / 100 - north
    const d = Math.hypot(dx, dy)
    if (d < 0.15) continue
    const direction = bearing(dx, dy)
    const height = points[p + 3] / (100 * h)
    const sector = (Math.round(direction) & 7) + 8 * Math.max(0, Math.min(2, Math.floor((height - 0.25) * 4)))
    const distance = d / ((reachAt(profile.reach, direction) * width) / 2)
    const k = owner * 24 + sector
    counts[k]++
    spread[k] += distance
  }
  trees.forEach((tree, t) => {
    const profile = tree[5]
    if (!profile) return
    profile.samples = 0
    profile.branches.fill(1)
    for (let row = 0; row < 24; row += 8) {
      const first = t * 24 + row
      let total = 0,
        sum = 0
      for (let i = first; i < first + 8; i++) {
        total += counts[i]
        sum += spread[i]
      }
      profile.samples += total
      if (total < 8) continue
      // Compare with this stem's own height band. Four neutral samples temper sparse sectors.
      for (let k = 0; k < 8; k++) {
        const i = first + k
        if (!counts[i]) continue
        const spreadBias = (spread[i] - (counts[i] * sum) / total) / (counts[i] + 4)
        // A small correction for relative density within this band. Flight angle and occlusion affect counts.
        const density = (counts[i] - total / 8) / (counts[i] + total / 8 + 8)
        const delta = spreadBias + 0.12 * density
        profile.branches[row + k] = Math.max(0.65, Math.min(1.2, 1 + delta))
      }
    }
  })
  return assignment
}

/** In an overlap inspect the closest contributing peak, using the same contour as the gap map. */
export function crownAt(trees: Crown[], east: number, north: number) {
  let index = -1,
    best = Infinity
  trees.forEach(([x, y, , , width, profile], i) => {
    if (!profile) return
    const distance = (east - x) ** 2 + (north - y) ** 2
    if (distance >= best) return
    const radius = (width / 2) * reachAt(profile.reach, bearing(east - x, north - y))
    if (distance <= radius * radius + 1e-5) {
      index = i
      best = distance
    }
  })
  return index
}
