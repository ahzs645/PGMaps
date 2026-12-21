import type { LabelBox } from '@pgmaps/geo-toolkit/map/illustration/labels'
import { clamp, distance, screen, type Label, type Place, type Point, type View } from './model'

// Use one order for the buffers sent to the worker and the faces it registers.
export const surveyFonts = [
  ['WynnBook', 'Wynn', '400'],
  ['WynnBold', 'Wynn', '700'],
  ['WynnFine', 'Wynn', '300'],
  ['WynnUprightBook', 'Upright', '400'],
  ['WynnUprightBold', 'Upright', '700'],
  ['WynnUprightFine', 'Upright', '300'],
] as const

// Survey measurements are capital heights. The font's em includes
// descenders, while the printed tracking is a fraction of cap height.
export function capRatio(l: Label) {
  return l.typeface?.ratio ?? (l.bold ? 0.88 : l.style === 'region' ? 0.85 : 0.86)
}
export function sizeAt(l: Label, z: number) {
  if (l.cap && l.capLimit) {
    const k = Math.min(1, l.capLimit / (l.cap * z))
    const scale = l.clearance && l.along ? 2 ** (Math.round(32 * Math.log2(k)) / 32) : k
    return (l.cap * z * scale) / capRatio(l)
  }
  const region = l.style === 'region' || l.style === 'district'
  const base = l.size ?? (region ? 14 : 10) / Math.max(1, l.minZoom)
  if (l.base && l.size && l.capLimit) return clamp(base * z, 4.9, l.capLimit) / capRatio(l)
  if (!l.base && !l.size) {
    const cap = l.style === 'water' ? 10.35 : 9
    return clamp((cap * z) / Math.max(1, l.minZoom), 7, l.style === 'note' ? 12 : 1.8 * cap) / capRatio(l)
  }
  return clamp(base * z * 1.04, Math.min(7, base * 1.3), region ? 21 : l.style === 'note' ? 14 : 16)
}
export function smooth(low: number, high: number, value: number) {
  const t = clamp((value - low) / (high - low))
  return t * t * (3 - 2 * t)
}

export function zoomOpacity({ minZoom, maxZoom }: { minZoom: number; maxZoom?: number }, z: number) {
  const enter = minZoom ? smooth(0.8 * minZoom, minZoom, z) : 1
  return maxZoom ? enter * (1 - smooth(maxZoom, 1.2 * maxZoom, z)) : enter
}

export function nameOpacity(l: Label | Place, z: number) {
  if (l.steps && !l.steps.includes(Math.floor(4 * Math.log2(z) + 1e-6))) return 0
  const alpha = l.base ? 1 : 0.94 * zoomOpacity(l, z)
  return l.fadeOut ? alpha * (1 - smooth(...l.fadeOut, z)) : alpha
}

export function glossOpacity(l: Label, z: number) {
  if (!l.gloss) return 0
  const step = 4 * Math.log2(z)
  const n = Math.floor(step)
  const on = (i: number) => l.gloss!.steps.includes(i)
  if (!on(n)) return 0
  if (!on(n - 1)) return smooth(0, 0.35, step - n)
  if (!on(n + 1)) return smooth(0, 0.35, n + 1 - step)
  return 1
}

// Distances stay in survey coordinates. A long river can span thousands
// of vertices, but a frame needs only the tangents under its letters.
export function printedCurve(l: Label) {
  const points = l.along!
  const distances = [0]
  for (let i = 1; i < points.length; i++) distances.push(distances[i - 1] + distance(points[i - 1], points[i]))
  const length = distances.at(-1)!
  function point(at: number): Point {
    let lo = 0,
      hi = points.length - 1
    while (hi > lo + 1) {
      const mid = (lo + hi) >> 1
      if (distances[mid] < at) lo = mid
      else hi = mid
    }
    const t = (at - distances[lo]) / (distances[hi] - distances[lo] || 1)
    const [x, y] = points[lo],
      [r, b] = points[hi]
    return [x + t * (r - x), y + t * (b - y)]
  }
  return (v: View, advances: number[], size: number) => {
    let fraction = l.fraction ?? 0.5
    if (l.river) {
      const t = clamp(16 * Math.log2(v.scale) + 28, 0, l.river.length - 1)
      const a = l.river[Math.floor(t)],
        b = l.river[Math.ceil(t)]
      if (a < 0) return []
      fraction = b < 0 ? a : a + (b - a) * (t - Math.floor(t))
    }
    const centre = fraction * length
    const [cx, cy] = screen(v, point(centre))
    const cap = size * capRatio(l)
    const tracking = (l.typeface?.spread ?? l.spread ?? 0.04) * cap
    const widths = l.advances?.map((w) => w * cap) ?? advances.map((w) => w * size)
    const width = widths.reduce((sum, w) => sum + w, 0) + tracking * (widths.length - 1)
    if (cx < -width || cy < -width || cx > v.width + width || cy > v.height + width) return []
    const lift = (l.lift ?? 0) * cap
    let offset = -width / 2
    const direction = point(centre + width / 2 / v.scale)[0] < point(centre - width / 2 / v.scale)[0] ? -1 : 1
    const boxes = widths.map((w) => {
      const at = centre + (direction * (offset + w / 2)) / v.scale
      const sample = Math.max(w, 0.8 * cap) / v.scale
      const [a, b] = point(at - sample),
        [r, s] = point(at + sample)
      const angle = Math.atan2(direction * (s - b), direction * (r - a))
      const [x, y] = screen(v, point(at))
      offset += w + tracking
      const dy = 0.18 * size - direction * lift
      return { x: x - dy * Math.sin(angle), y: y + dy * Math.cos(angle), angle, width: Math.max(w, 1), height: size }
    })
    return boxes
  }
}

export function curved(v: View, l: Label, advances: number[], size: number) {
  const points = l.along!
  const tracking = Math.max(-0.03, l.spread ?? 0.04) * capRatio(l) * size
  const widths = advances.map((a) => a * size)
  const path = points.map((p) => screen(v, p))
  const lengths = [0]
  for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1] + distance(path[i], path[i - 1]))
  const total = lengths[lengths.length - 1]
  const width = widths.reduce((a, b) => a + b, 0) + tracking * (widths.length - 1)
  // Re-centre detail names on the visible river.
  let start = total,
    end = 0
  for (let i = 1; i < path.length; i++) {
    let lo = 0,
      hi = 1
    for (const axis of [0, 1] as const) {
      const a = path[i - 1][axis],
        delta = path[i][axis] - a
      const bound = axis ? v.height : v.width
      if (!delta) {
        if (a < 0 || a > bound) lo = 2
        continue
      }
      const t0 = -a / delta,
        t1 = (bound - a) / delta
      lo = Math.max(lo, Math.min(t0, t1))
      hi = Math.min(hi, Math.max(t0, t1))
    }
    if (lo > hi) continue
    const d = lengths[i] - lengths[i - 1]
    start = Math.min(start, lengths[i - 1] + lo * d)
    end = Math.max(end, lengths[i - 1] + hi * d)
  }
  if (end - start < width * 0.45) return []
  let at = (start + end - width) / 2 - Math.min(size, (total - end + start) * 0.16)
  const boxes: LabelBox[] = []
  let i = 1
  for (let j = 0; j < widths.length; j++) {
    const mid = at + widths[j] / 2
    while (i < path.length - 1 && lengths[i] < mid) i++
    const a = path[i - 1],
      b = path[i]
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0])
    const along = mid - lengths[i - 1]
    const dy = size * 0.07
    boxes.push({
      x: a[0] + along * Math.cos(angle) - dy * Math.sin(angle),
      y: a[1] + along * Math.sin(angle) + dy * Math.cos(angle),
      angle,
      width: Math.max(widths[j], 1),
      height: size,
    })
    at += widths[j] + tracking
  }
  return boxes
}
