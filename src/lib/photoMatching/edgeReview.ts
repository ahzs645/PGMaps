import type { FacadeResult, FeatureKind } from './facade'
import { surfaceCamera, type SurfaceCamera, type Vec3 } from './surfaceProjection'

type Segment = { x: number; y: number; u: number; v: number }
type Observation = { segment: Segment; a: Vec3; b: Vec3 }
export type EdgeReview = {
  eye: Vec3
  width: number
  height: number
  unresolved?: { kind: FeatureKind; id: number }[]
  unsupported: { kind: FeatureKind; id: number; adjusted?: boolean; total: number; unsupported: number }[]
  extra: Observation[]
}

// Retain a compact review, never the bitmap or the depth buffers. A
// feature that is too small for a meaningful comparison casts no vote.
export function edgeReview(view: SurfaceCamera, result: FacadeResult): EdgeReview {
  const { width, height } = view.pose
  const camera = surfaceCamera(view)
  const totals = new Map<string, EdgeReview['unsupported'][number]>()
  const skipped = new Map<number, { kind: FeatureKind; id: number }>()
  for (const { kind, id, x, y, u, v, supported, unresolved, adjusted } of result.lines) {
    if (unresolved) {
      skipped.set(id, { kind, id })
      continue
    }
    if (Math.hypot(u - x, v - y) < 8) continue
    const key = kind + '/' + id
    const group = totals.get(key) ?? { kind, id, ...(adjusted ? { adjusted } : {}), total: 0, unsupported: 0 }
    group.total++
    if (!supported) group.unsupported++
    totals.set(key, group)
  }
  const extra = result.extra.flatMap((segment) => {
    const { x, y, u, v } = segment
    const at = (t: number) => camera.sample(result.depth, x + t * (u - x), y + t * (v - y))
    const a = at(0.12),
      b = at(0.88),
      mid = at(0.5)
    // Avoid joining separate wall depths across a silhouette.
    if (!a || !b || !mid || distance(mid, a, b) > 0.25) return []
    return [{ segment, a, b }]
  })
  return {
    eye: view.eye,
    width,
    height,
    extra,
    unresolved: [...skipped.values()],
    unsupported: [...totals.values()].filter((g) => g.unsupported / g.total >= 0.75),
  }
}

const diff = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
function distance(p: Vec3, a: Vec3, b: Vec3) {
  const axis = diff(b, a),
    v = diff(p, a)
  const t = Math.max(0, Math.min(1, dot(axis, v) / Math.max(1e-9, dot(axis, axis))))
  return Math.hypot(v[0] - t * axis[0], v[1] - t * axis[1], v[2] - t * axis[2])
}
function corresponds(first: Observation, second: Observation) {
  const u = diff(first.a, first.b),
    v = diff(second.a, second.b)
  const lengths = Math.hypot(...u) * Math.hypot(...v)
  if (lengths < 0.25 || Math.abs(dot(u, v)) < 0.97 * lengths) return false
  const shorter = dot(u, u) < dot(v, v) ? first : second
  const longer = shorter === first ? second : first
  return distance(shorter.a, longer.a, longer.b) < 0.45 && distance(shorter.b, longer.a, longer.b) < 0.45
}

/** Report review candidates only. A second crop of the same image does
 * not count as another viewpoint. Use photo numbers, no paths or GPS. */
export function compareReviews(views: readonly (EdgeReview | undefined)[]) {
  const items = views.flatMap((r, i) => (r ? [{ ...r, photo: i + 1 }] : []))
  const sameElement = new Map<string, { kind: FeatureKind; id: number; adjusted?: boolean; photos: Set<number> }>()
  const photoOnly: { photo: number; segment: Segment; alsoIn: number[] }[] = []
  for (const item of items) {
    const others = items.filter((other) => other.photo > item.photo && Math.hypot(...diff(other.eye, item.eye)) > 1)
    for (const { kind, id, adjusted } of item.unsupported) {
      const key = kind + '/' + id
      for (const other of others) {
        if (!other.unsupported.some((g) => g.kind === kind && g.id === id)) continue
        const entry = sameElement.get(key) ?? { kind, id, adjusted, photos: new Set<number>() }
        entry.photos.add(item.photo).add(other.photo)
        sameElement.set(key, entry)
      }
    }
    for (const candidate of item.extra) {
      const alsoIn = others
        .filter((other) => other.extra.some((line) => corresponds(candidate, line)))
        .map((other) => other.photo)
      if (alsoIn.length) photoOnly.push({ photo: item.photo, segment: candidate.segment, alsoIn })
    }
  }
  const repeated = [...sameElement.values()].map(({ kind, id, adjusted, photos }) => ({
    kind,
    id,
    source: adjusted ? 'display' : id > 0 ? 'Revit' : 'shell',
    photos: [...photos],
  }))
  return {
    format: 'pgmaps-edge-review-v1',
    status: 'needs-review',
    // Keep roof discrepancies available for visual inspection, separate
    // from openings and wall edges that can inform a camera check.
    repeated: repeated.filter((e) => e.kind !== 'roofline'),
    roofContext: repeated.filter((e) => e.kind === 'roofline'),
    photoOnly,
    frames: items.map(({ photo, width, height, unsupported, unresolved, extra }) => ({
      photo,
      width,
      height,
      unsupported,
      unresolved,
      unexplained: extra.map((e) => e.segment),
    })),
  }
}
