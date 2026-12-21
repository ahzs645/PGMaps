import { bearing, fitBranches, fitProfile, reachAt } from './crownProfile'
import type { Crown } from './forestScene'

/** Square 1 m cells and corner terrain posts in cm, south row first, origin at tile centre. */
type CrownGrid = { canopy: Int16Array; ground: Int16Array; trees: Crown[]; points?: Int16Array }
const tall = 500 // centimetres

/** Union of projected crowns. Both the diagnostics and CSV use cell centres. */
export function crownFootprint(trees: Crown[], size: number) {
  const cover = new Uint8Array(size * size)
  const middle = (size - 1) / 2
  for (const [x, y, , , width, profile] of trees) {
    // Round the search bounds outwards. Float32 ratios can put an exact 5 m radius just below 5.
    const r = profile ? Math.ceil((width / 2) * Math.max(...profile.reach)) : width / 2
    for (let j = Math.max(0, Math.ceil(y + middle - r)); j < size && j <= y + middle + r; j++)
      for (let i = Math.max(0, Math.ceil(x + middle - r)); i < size && i <= x + middle + r; i++) {
        const dx = i - middle - x,
          dy = j - middle - y
        const radius = profile ? (reachAt(profile.reach, bearing(dx, dy)) * width) / 2 : r
        if (dx * dx + dy * dy <= radius * radius + (profile ? 1e-5 : 0)) cover[j * size + i] = 1
      }
  }
  return cover
}

export function scoreCrowns(canopy: Int16Array, footprint: Uint8Array) {
  if (canopy.length !== footprint.length) throw Error('Mismatched crown grid')
  let valid = 0,
    high = 0,
    model = 0,
    both = 0
  for (let k = 0; k < canopy.length; k++) {
    if (canopy[k] < 0) continue
    valid++
    const measured = canopy[k] > tall
    if (measured) high++
    if (footprint[k]) {
      model++
      if (measured) both++
    }
  }
  const ratio = (n: number, d: number) => (d ? n / d : null)
  return {
    valid,
    high,
    model,
    both,
    cover: ratio(model, valid),
    iou: ratio(both, high + model - both),
    recall: ratio(both, high),
    precision: ratio(both, model),
  }
}

// A fine peak search complements the original, more heavily smoothed stand.
// Clip a cell's contribution to its third-highest neighbour support before smoothing.
function finePeaks(canopy: Int16Array, size: number) {
  const height = new Int16Array(canopy.length)
  const smooth = new Float32Array(canopy.length)
  for (let k = 0; k < canopy.length; k++) {
    if (canopy[k] <= tall) continue
    const x = k % size,
      y = Math.floor(k / size)
    let a = 0,
      b = 0,
      c = 0,
      total = 0
    for (let j = Math.max(0, y - 1); j <= Math.min(size - 1, y + 1); j++)
      for (let i = Math.max(0, x - 1); i <= Math.min(size - 1, x + 1); i++) {
        const h = canopy[j * size + i]
        if (h <= tall) continue
        if (h > a) {
          c = b
          b = a
          a = h
        } else if (h > b) {
          c = b
          b = h
        } else if (h > c) c = h
        total += h
      }
    height[k] = c
    // A clipped centre plus a trimmed mean of the 3 × 3 window.
    smooth[k] = Math.min(c, canopy[k]) + (total - a - b) / 7
  }
  const peaks: number[] = []
  for (let k = 0; k < canopy.length; k++) {
    if (height[k] < 800 || canopy[k] < height[k] * 0.65) continue
    const x = k % size,
      y = Math.floor(k / size)
    let peak = true,
      low = Infinity,
      support = 0
    for (let j = Math.max(0, y - 2); j <= Math.min(size - 1, y + 2); j++)
      for (let i = Math.max(0, x - 2); i <= Math.min(size - 1, x + 2); i++) {
        const n = j * size + i
        if (smooth[n] > smooth[k] || (smooth[n] === smooth[k] && n < k)) peak = false
        if (canopy[n] >= 0) low = Math.min(low, canopy[n])
        if (canopy[n] > Math.max(tall, height[k] * 0.45)) support++
      }
    if (peak && support >= 6 && height[k] - low >= 100) peaks.push(k)
  }
  return { peaks: peaks.sort((a, b) => smooth[b] - smooth[a]), height }
}

// Grow in 25 cm radial steps. Additional low cells cost more than a missed tall cell.
// The height limit keeps a group of short stems from receiving a single broad disk.
function fitWidth(canopy: Int16Array, size: number, x: number, y: number, h: number, nearest: Uint8Array) {
  const limit = Math.floor(Math.min(6, h * 0.28) * 4)
  const support = new Float32Array(limit + 1)
  const minimumHeight = Math.max(tall, 0.3 * h * 100)
  for (let j = Math.max(0, y - 6); j <= Math.min(size - 1, y + 6); j++)
    for (let i = Math.max(0, x - 6); i <= Math.min(size - 1, x + 6); i++) {
      const d = (x - i) ** 2 + (y - j) ** 2
      const ring = Math.ceil(Math.sqrt(d) * 4)
      if (ring > limit) continue
      const z = canopy[j * size + i]
      if (z < 0) continue
      // Retain weak support for overlapping branches nearer the other peak.
      support[ring] += z <= minimumHeight ? -1.5 : d > nearest[j * size + i] ? 0.25 : 1
    }
  let score = 0,
    best = -Infinity,
    r = 4
  for (let k = 0; k <= limit; k++) {
    score += support[k]
    if (k >= 4 && score > best) {
      best = score
      r = k
    }
  }
  return (2 * r) / 4 // diameter in metres
}

/** Keep the original centres and heights, adding only separated, supported peaks in gaps. */
function detect({ canopy, ground, trees }: CrownGrid) {
  const size = Math.sqrt(canopy.length)
  if (!Number.isInteger(size) || !size || ground.length !== (size + 1) ** 2)
    throw Error('Invalid canopy or terrain grid')
  const middle = (size - 1) / 2
  const result: Crown[] = trees.map((t) => [...t])
  const { peaks, height } = finePeaks(canopy, size)
  for (const k of peaks) {
    const i = k % size,
      j = Math.floor(k / size),
      h = height[k] / 100,
      x = i - middle,
      y = j - middle
    if (result.some(([cx, cy, , ch]) => (cx - x) ** 2 + (cy - y) ** 2 < Math.max(3, Math.min(h, ch) * 0.16) ** 2))
      continue
    const p = j * (size + 1) + i
    const posts = [ground[p], ground[p + 1], ground[p + size + 1], ground[p + size + 2]]
    if (posts.includes(-32768)) continue
    const z = posts.reduce((s, v) => s + v, 0) / 400
    result.push([x, y, z, h, 0])
  }
  const nearest = new Uint8Array(canopy.length).fill(255)
  for (const [east, north] of result) {
    const x = Math.round(east + middle),
      y = Math.round(north + middle)
    for (let j = Math.max(0, y - 6); j <= Math.min(size - 1, y + 6); j++)
      for (let i = Math.max(0, x - 6); i <= Math.min(size - 1, x + 6); i++) {
        const k = j * size + i
        nearest[k] = Math.min(nearest[k], (x - i) ** 2 + (y - j) ** 2)
      }
  }
  for (const tree of result)
    tree[4] = fitWidth(canopy, size, Math.round(tree[0] + middle), Math.round(tree[1] + middle), tree[3], nearest)
  return { result, nearest, size }
}
export function reconstructCrowns(scan: CrownGrid) {
  return detect(scan).result
}

export function measureCrowns(canopy: Int16Array, trees: Crown[]) {
  const footprint = crownFootprint(trees, Math.sqrt(canopy.length))
  return { trees, footprint, stats: scoreCrowns(canopy, footprint) }
}
function compare(scan: CrownGrid) {
  const { result, nearest, size } = detect(scan)
  const shaped = result.map((tree) => fitProfile(tree, scan.canopy, nearest, size))
  if (scan.points) fitBranches(shaped, scan.points, size)
  return {
    original: measureCrowns(scan.canopy, scan.trees),
    fitted: measureCrowns(scan.canopy, result),
    asymmetric: measureCrowns(scan.canopy, shaped),
  }
}

// Survey arrays are immutable. Both renderers, the map and plot exports use this same result.
const cached = new WeakMap<CrownGrid, ReturnType<typeof compare>>()
export function surveyCrowns(scan: CrownGrid) {
  let models = cached.get(scan)
  if (!models) {
    models = compare(scan)
    cached.set(scan, models)
  }
  return models
}
export type CrownModel = keyof ReturnType<typeof compare>
export function crownCell(height: number, covered: number) {
  if (height < 0) return 'missing'
  if (height > tall) return covered ? 'matched' : 'missed'
  return covered ? 'excess' : 'low'
}
