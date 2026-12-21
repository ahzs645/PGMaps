import type { LabelBox } from '@pgmaps/geo-toolkit/map/illustration/labels'
import { clamp, distance, screen, type Label, type View } from './model'

// Survey measurements are capital heights. The font's em includes
// descenders, while the printed tracking is a fraction of cap height.
export function capRatio(l: Label) {
  return l.bold ? 0.88 : l.style === 'region' ? 0.85 : 0.86
}
export function sizeAt(l: Label, z: number) {
  const region = l.style === 'region' || l.style === 'district'
  const base = l.size ?? (region ? 14 : 10) / Math.max(1, l.minZoom)
  if (l.base && l.size && l.capLimit) return clamp(base * z, 4.9, l.capLimit) / capRatio(l)
  if (!l.base && !l.size) {
    const cap = l.style === 'water' ? 10.35 : 9
    return clamp((cap * z) / Math.max(1, l.minZoom), 7, l.style === 'note' ? 12 : 1.8 * cap) / capRatio(l)
  }
  return clamp(base * z * 1.04, Math.min(7, base * 1.3), region ? 21 : l.style === 'note' ? 14 : 16)
}
export function nameOpacity(l: Label, z: number) {
  if (!l.base) return clamp((z / l.minZoom - 0.85) / 0.15)
  const t = l.style === 'region' ? clamp((10 - z) / 3) : clamp((24 - z) / 8)
  return t * t * (3 - 2 * t)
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
  let at = (total - width) / 2
  if (!l.base) {
    // Re-centre detail names on the visible river. Printed offshore names
    // stay on the survey so the gap in the contours tracks the same glyphs.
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
    at = (start + end - width) / 2 - Math.min(size, (total - end + start) * 0.16)
  }
  const boxes: LabelBox[] = []
  let i = 1
  for (let j = 0; j < widths.length; j++) {
    const mid = at + widths[j] / 2
    while (i < path.length - 1 && lengths[i] < mid) i++
    const a = path[i - 1],
      b = path[i]
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0])
    const along = mid - lengths[i - 1]
    const dy = l.base ? size * 0.18 : size * 0.07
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
