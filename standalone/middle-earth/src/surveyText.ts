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
    const scale = l.along ? 2 ** (Math.round(32 * Math.log2(k)) / 32) : k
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

// Paths keep their survey direction and cumulative arc length. Resample only
// when a bend would be tight compared with the current letter height.
type Path = ReturnType<typeof measure>
type Span = [number, number]
function measure(points: Point[]) {
  const lengths = new Float64Array(points.length)
  for (let i = 1; i < points.length; i++) lengths[i] = lengths[i - 1] + distance(points[i - 1], points[i])
  return { points, lengths, length: lengths[lengths.length - 1] }
}
function pointAt({ points, lengths }: Path, at: number): Point {
  let a = 0,
    b = points.length - 1
  while (b > a + 1) {
    const mid = (a + b) >> 1
    if (lengths[mid] < at) a = mid
    else b = mid
  }
  const t = (at - lengths[a]) / (lengths[b] - lengths[a] || 1)
  return [points[a][0] + (points[b][0] - points[a][0]) * t, points[a][1] + (points[b][1] - points[a][1]) * t]
}
function soften(path: Path, cap: number) {
  const radius = cap * 2.5
  const interval = Math.max(radius / 8, path.length / 4000, 0.001)
  const n = Math.max(1, Math.ceil(path.length / interval))
  const half = Math.max(1, Math.round(radius / interval))
  const xs = new Float64Array(n + 2),
    ys = new Float64Array(n + 2)
  for (let i = 0; i <= n; i++) {
    const [x, y] = pointAt(path, (path.length * i) / n)
    xs[i + 1] = xs[i] + x
    ys[i + 1] = ys[i] + y
  }
  const result: Point[] = []
  for (let i = 0; i <= n; i++) {
    const r = Math.min(half, i, n - i)
    const avg = (s: Float64Array) => (s[i + r + 1] - s[i - r]) / (2 * r + 1)
    result.push([avg(xs), avg(ys)])
  }
  return measure(result)
}
function project(path: Path, [x, y]: Point) {
  let best = Infinity,
    arc = 0
  for (let i = 1; i < path.points.length; i++) {
    const [a, b] = path.points[i - 1]
    const dx = path.points[i][0] - a,
      dy = path.points[i][1] - b
    const t = clamp(((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1))
    const err = (x - a - t * dx) ** 2 + (y - b - t * dy) ** 2
    if (err < best) {
      best = err
      arc = path.lengths[i - 1] + t * (path.lengths[i] - path.lengths[i - 1])
    }
  }
  return arc
}
// Keep the visible stretches separate when a river leaves and re-enters
// the viewport. The chosen anchor must never land in an invisible gap.
function spans(path: Path, v: View, cap: number) {
  const margin = Math.max(1.6 * cap, 28 / v.scale)
  const rx = v.width / (2 * v.scale) - margin,
    ry = v.height / (2 * v.scale) - margin
  const visible: Span[] = []
  let first = -1
  for (let i = 0; i < path.points.length; i++) {
    const p = path.points[i]
    const inside = Math.abs(p[0] - v.at[0]) < rx && Math.abs(p[1] - v.at[1]) < ry
    if (inside && first < 0) first = i
    if (first >= 0 && (!inside || i + 1 === path.points.length)) {
      visible.push([path.lengths[first], path.lengths[inside ? i : i - 1]])
      first = -1
    }
  }
  return visible
}
function reaches(visible: Span[], length: number, width: number, junctions: number[], gap: number) {
  // Prefer the reach between two tributaries, then allow junctions, and
  // finally the end caps. Never squeeze a long name across a short reach.
  const fit = (s: Span[]) => s.filter(([a, b]) => b - a >= width)
  const inside = fit(visible.map(([a, b]) => [Math.max(a, gap / 2), Math.min(b, length - gap / 2)]))
  if (!inside.length) return fit(visible)
  let open = inside
  for (const j of junctions) {
    const split: Span[] = []
    for (const [a, b] of open) {
      if (j + gap <= a || j - gap >= b) split.push([a, b])
      else split.push([a, j - gap], [j + gap, b])
    }
    open = fit(split)
  }
  return open.length ? open : inside
}

export function printedCurve(l: Label) {
  const raw = measure(l.along!)
  const cache = new Map<number, { path: Path; forks: number[] }>()
  const [left, top, right, bottom] = raw.points.reduce(
    ([x, y, r, b], [u, v]) => [Math.min(x, u), Math.min(y, v), Math.max(r, u), Math.max(b, v)],
    [Infinity, Infinity, -Infinity, -Infinity],
  )
  return (v: View, advances: number[], size: number, includeGloss = false, delta = 0): LabelBox[] => {
    const z = v.scale
    if (
      left > v.at[0] + v.width / 2 / z ||
      right < v.at[0] - v.width / 2 / z ||
      top > v.at[1] + v.height / 2 / z ||
      bottom < v.at[1] - v.height / 2 / z
    )
      return []
    const cap = (size * capRatio(l)) / z
    const key = l.smoothPath ? Math.round(Math.log2(cap) * 1e6) : 0
    let entry = cache.get(key)
    if (!entry) {
      const path = l.smoothPath ? soften(raw, cap) : raw
      entry = { path, forks: (l.junctions ?? []).map((p) => project(path, p)) }
      if (cache.size >= 3) cache.delete(cache.keys().next().value!)
      cache.set(key, entry)
    }
    const { path, forks } = entry
    const track = l.typeface?.spread ?? l.spread ?? 0.04
    const widths = l.advances ?? advances.map((a) => a / capRatio(l))
    const units = l.centers
      ? widths[0] - 2 * l.centers[0]
      : widths.reduce((sum, n) => sum + n, 0) + track * (widths.length - 1)
    const half = (units * cap) / 2
    const trueCap = Math.min(l.cap ?? cap, (l.capLimit ?? Infinity) / z)
    const width = units * trueCap
    const visible = spans(path, v, trueCap)
    const candidates = l.junctions ? reaches(visible, path.length, width, forks, 1.2 * trueCap + 14 / z) : visible
    if (!candidates.length) return []
    const aim = (l.choices?.[Math.floor(4 * Math.log2(z) + 1e-6)] ?? l.fraction ?? 0.5) * path.length
    const cost = ([a, b]: Span) => Math.max(0, a - aim, aim - b)
    const [lo, hi] = candidates.reduce((best, s) => (cost(s) < cost(best) ? s : best))
    const centre = (hi - lo < width ? (lo + hi) / 2 : clamp(aim, lo + width / 2, hi - width / 2)) + (delta * width) / 2
    if (delta && (centre < width / 2 || centre + width / 2 > path.length)) return []
    const dir = pointAt(path, centre + half)[0] < pointAt(path, centre - half)[0] ? -1 : 1
    const lift = (l.lift ?? 0) * cap * z
    function glyph(at: number, w: number, rise: number, em: number) {
      const sample = Math.max(w, 0.8) * cap
      const [x0, y0] = pointAt(path, at - sample),
        [x1, y1] = pointAt(path, at + sample)
      const angle = Math.atan2(dir * (y1 - y0), dir * (x1 - x0))
      const [x, y] = screen(v, pointAt(path, at))
      const dy = 0.16 * em - dir * lift + rise
      return {
        x: x - dy * Math.sin(angle),
        y: y + dy * Math.cos(angle),
        angle,
        width: Math.max(w * cap * z, 1),
        height: em,
      }
    }
    let offset = -units / 2
    const boxes = widths.map((w, i) => {
      const at = centre + dir * ((l.centers?.[i] ?? offset + w / 2) * cap)
      offset += w + track
      return glyph(at, w, 0, size)
    })
    if (includeGloss && l.translation && l.gloss) {
      const ratio = l.gloss.ratio
      const rise = cap * z * (0.62 + 0.72 * ratio)
      const { centers, advances } = l.translation
      for (let i = 0; i < centers.length; i++)
        boxes.push(glyph(centre + dir * centers[i] * cap, advances[i], rise, size * ratio))
    }
    if (delta && boxes.some((b) => b.x < 12 || b.y < 12 || b.x > v.width - 12 || b.y > v.height - 12)) return []
    return boxes
  }
}
