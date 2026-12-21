import { project, unresolvedFrames, type FacadeRequest, type FeatureEdge } from './facade'
import { surfaceCamera, surfaceDepth, type SurfaceCamera, type Vec3 } from './surfaceProjection'
import type { Pixels } from './skylineFit'

export type WindowRequest = Omit<FacadeRequest, 'view' | 'pixels'> & {
  frames: { photo: number; view: SurfaceCamera; pixels: Pixels }[]
}
type Point = [number, number]
type Segment = [Point, Point]
type Pair = [Segment, Segment]
type Observation = {
  photo: number
  original: Pair
  display?: Pair
  measured?: Pair
  width?: number
  shift?: number
  displayError?: number
  originalError?: number
  sharedShift?: boolean
  unresolved: boolean
}
type Glazing = { id: number; originalWidth: number; displayWidth?: number; views: Observation[] }

function jambs(edges: FeatureEdge[]) {
  const result = new Map<number, FeatureEdge[]>()
  for (const e of edges) {
    if (e.kind !== 'window' || e.id <= 0 || Math.abs(e.a[1] - e.b[1]) < 0.01) continue
    const pair = result.get(e.id) ?? []
    pair.push(e.a[1] < e.b[1] ? e : { ...e, a: e.b, b: e.a })
    result.set(e.id, pair)
  }
  return result
}

const width = ([{ a }, { a: b }]: FeatureEdge[]) => Math.hypot(a[0] - b[0], a[2] - b[2])
const mix = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
const middle = ([a, b]: Segment) => mix(a, b, 0.5)
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])

// Search the photograph independently of any display patch. Follow two opposing
// transitions over the height of the panel, allowing for perspective and roll.
// Blue glass can have almost the same luminance as the masonry around it.
function measure({ width: w, height: h, data }: Pixels, [left, right]: Pair) {
  const span = distance(middle(left), middle(right))
  const radius = Math.min(30, Math.ceil(span * 1.2))
  const line = (dx: number): Segment => [mix(left[0], right[0], dx / span), mix(left[1], right[1], dx / span)]
  const read = (x: number, y: number, tint = false) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return
    const i = (Math.floor(y) * w + Math.floor(x)) * 4
    if (tint) return data[i + 2] - data[i]
    return data[i] * 0.95 + data[i + 1] * 0.3 - data[i + 2] * 0.25
  }
  const peaks: { dx: number; value: number }[] = []
  for (let dx = -radius; dx <= span + radius; dx++) {
    const a = line(dx - 1.5),
      b = line(dx + 1.5)
    let sum = 0,
      count = 0
    for (let row = 0; row < 15; row++) {
      const t = 0.15 + row * 0.05
      const l = read(...mix(...a, t)),
        r = read(...mix(...b, t))
      if (l == null || r == null) continue
      sum += Math.max(-55, Math.min(55, r - l))
      count++
    }
    if (count >= 12 && Math.abs(sum / count) >= 18) peaks.push({ dx, value: sum / count })
  }
  // The gap between two windows also has opposing edges. Require a
  // continuous dark or cool strip between the two sides, with a return
  // to the surrounding material on both sides. Reject ambiguous pairs.
  function contrast(a: number, b: number) {
    let tint = 0,
      shade = 0,
      count = 0
    for (let row = 0; row < 7; row++) {
      const t = 0.2 + row * 0.1
      const l = mix(...line(a - 3), t),
        r = mix(...line(b + 3), t)
      const outsideL = read(...l),
        outsideR = read(...r)
      if (outsideL == null || outsideR == null) continue
      for (const f of [0.2, 0.4, 0.6, 0.8]) {
        const mid = mix(...line(a + (b - a) * f), t)
        shade += Math.min(60, Math.min(outsideL, outsideR) - read(...mid)!)
        tint += Math.min(30, read(...mid, true)! - Math.max(read(...l, true)!, read(...r, true)!))
        count++
      }
    }
    return count >= 20 ? (shade + 2 * tint) / count : 0
  }
  const pairs = []
  for (const a of peaks) {
    for (const b of peaks) {
      const size = b.dx - a.dx
      if (a.value >= 0 || size < Math.max(8, 0.35 * span) || size > 1.6 * span || a.value * b.value >= 0) continue
      const shift = (a.dx + b.dx - span) / 2
      if (Math.abs(shift) > span) continue
      // Do not span a second strong return (e.g. a corner beyond the frame).
      if (
        peaks.some(
          (p) =>
            p.dx > a.dx + 3 &&
            p.dx < b.dx - 3 &&
            (p.value > Math.max(32, 0.85 * b.value) || p.value < Math.min(-32, 0.85 * a.value)),
        )
      )
        continue
      const inner = contrast(a.dx, b.dx)
      if (inner < 18) continue
      const score = Math.min(Math.abs(a.value), Math.abs(b.value)) + 0.4 * inner - 13 * Math.abs(shift / span)
      if (score >= 17) pairs.push({ a: a.dx, b: b.dx, shift, score })
    }
  }
  pairs.sort((a, b) => b.score - a.score)
  const best = pairs[0]
  if (
    !best ||
    pairs.some((p) => p.score >= best.score * 0.9 && Math.max(Math.abs(p.a - best.a), Math.abs(p.b - best.b)) > 3)
  )
    return
  // The three-pixel gradient can have a flat maximum on a sharp
  // transition. Use its centre so two ties do not enlarge the panel.
  function centre(dx: number) {
    const peak = peaks.find((p) => p.dx === dx)!
    const near = peaks.filter((p) => Math.abs(p.dx - dx) <= 2 && p.value / peak.value >= 0.98)
    return near.reduce((sum, p) => sum + p.dx, 0) / near.length
  }
  const a = centre(best.a),
    b = centre(best.b)
  if (b - a < 8) return
  const measured: Pair = [line(a), line(b)]
  return { measured, shift: (a + b - span) / 2, ratio: (b - a) / span }
}

const median = (values: number[]) => {
  const a = values.slice().sort((x, y) => x - y)
  return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2
}
function describe(item: Glazing, eyes: Map<number, Vec3>) {
  // Bracket a representative width with independent cameras. A duplicate
  // may be useful to inspect but cannot make a one-view diagnosis repeat.
  const independent: Observation[] = []
  for (const v of item.views) {
    if (v.width == null) continue
    const [x, y, z] = eyes.get(v.photo)!
    if (
      independent.some((other) => {
        const [a, b, c] = eyes.get(other.photo)!
        return Math.hypot(x - a, y - b, z - c) <= 1
      })
    )
      continue
    independent.push(v)
  }
  const widths = independent.map((v) => v.width!)
  const measuredWidth = widths.length ? median(widths) : undefined
  const photos = independent.map((v) => v.photo)
  const verdict = () => {
    if (item.views.every((v) => v.unresolved)) return 'unresolved'
    if (measuredWidth == null || widths.length < 2) return 'uncertain'
    if (widths.some((x) => Math.abs(x - measuredWidth) > 0.2 * measuredWidth)) return 'uncertain'
    // A centre shift alone can be a camera error. Require agreement on
    // projected position as well as width before favouring a display span.
    const patch = item.displayWidth
    if (
      patch != null &&
      independent.every(
        (v) =>
          v.displayError! <= 3 && v.displayError! + 1 < v.originalError! && Math.abs(v.width! - patch) <= 0.2 * patch,
      )
    )
      return 'display'
    if (widths.every((x) => x < 0.75 * item.originalWidth) || widths.every((x) => x > 1.25 * item.originalWidth))
      return 'span'
    if (widths.some((x) => Math.abs(x - item.originalWidth) > item.originalWidth * 0.25)) return 'uncertain'
    if (independent.some((v) => v.sharedShift)) return 'camera'
    return median(independent.map((v) => Math.abs(v.shift!))) > 3 ? 'shift' : 'aligned'
  }
  return { ...item, photos, measuredWidth, verdict: verdict() } as const
}

export function compareWindows({ mesh, edges, reference = [], frames }: WindowRequest) {
  const windows = new Map<number, Glazing>()
  const eyes = new Map<number, Vec3>()
  const patched = new Set(reference.map((e) => e.id))
  const raw = edges
    .filter((e) => e.kind === 'window' && !patched.has(e.id))
    .concat(reference.filter((e) => e.kind === 'window'))
  const originals = jambs(raw)
  const display = jambs(edges.filter((e) => patched.has(e.id)))
  for (const { photo, view, pixels } of frames) {
    eyes.set(photo, view.eye)
    const depth = surfaceDepth(mesh, view)
    const lines = project(raw, view, depth)
    const unresolved = unresolvedFrames(lines)
    const camera = surfaceCamera(view)
    const point = (v: Vec3) => camera.pixel(camera.transform(...v))
    function projectPair(pair: FeatureEdge[]): Pair | undefined {
      const sides: Segment[] = []
      for (const { a, b } of pair) {
        const [x, y, d] = point(a),
          [u, v, e] = point(b)
        if (d < 0.1 || e < 0.1) return
        sides.push([
          [x, y],
          [u, v],
        ])
      }
      if (sides.length !== 2) return
      const [a, b] = sides
      return middle(a)[0] < middle(b)[0] ? [a, b] : [b, a]
    }
    const controls: Observation[] = []
    for (const id of new Set(lines.map((l) => l.id))) {
      const pair = originals.get(id)
      if (pair?.length !== 2) continue
      const original = projectPair(pair)
      if (!original) continue
      const patch = display.get(id)
      const item = windows.get(id) ?? {
        id,
        originalWidth: width(pair),
        displayWidth: patch && width(patch),
        views: [] as Observation[],
      }
      const viewItem: Observation = {
        photo,
        original,
        display: patch && projectPair(patch),
        unresolved: unresolved.has(id),
      }
      // A short visible fragment cannot establish an entire window. Full
      // jamb samples must be on the visible plane, even in a clipped view.
      if (!viewItem.unresolved)
        viewItem.unresolved = pair.some(({ a, b }) => {
          const [x, y, d] = point(a),
            [u, v, e] = point(b)
          return [0.15, 0.5, 0.85].some(
            (t) => !camera.visible(depth, x + (u - x) * t, y + (v - y) * t, 1 / ((1 - t) / d + t / e), 0.6),
          )
        })
      if (!viewItem.unresolved) {
        const fit = measure(pixels, original)
        if (fit) {
          viewItem.measured = fit.measured
          viewItem.width = fit.ratio * item.originalWidth
          viewItem.shift = fit.shift
          // Measure across each jamb. An adjusted sill changes the
          // midpoint height, which is independent of the glass width.
          const error = (pair: Pair) =>
            pair.reduce((sum, [a, b], i) => {
              const [x, y] = middle(fit.measured[i])
              return sum + Math.abs((x - a[0]) * (b[1] - a[1]) - (y - a[1]) * (b[0] - a[0])) / (2 * distance(a, b))
            }, 0)
          viewItem.originalError = error(original)
          if (viewItem.display) viewItem.displayError = error(viewItem.display)
          else if (Math.abs(fit.ratio - 1) <= 0.2) controls.push(viewItem)
        }
      }
      item.views.push(viewItem)
      windows.set(id, item)
    }
    // A common displacement across separated, width-consistent openings
    // suggests checking the camera first. Neither a patched pane nor a
    // single repeated vertical seam gets to corroborate its own offset.
    for (const current of controls) {
      if (Math.abs(current.shift!) <= 3) continue
      const centre = (v: Observation) => mix(middle(v.original[0]), middle(v.original[1]), 0.5)
      const support = [current]
      for (const other of controls) {
        if (Math.abs(other.shift! - current.shift!) > 2 || Math.abs(other.shift!) <= 3) continue
        if (support.every((v) => distance(centre(v), centre(other)) >= 16)) support.push(other)
      }
      if (support.length >= 3) current.sharedShift = true
    }
  }
  return [...windows.values()].filter((item) => item.views.length > 1).map((item) => describe(item, eyes))
}
export type WindowComparison = ReturnType<typeof compareWindows>
