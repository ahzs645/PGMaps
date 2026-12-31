import { maskRings } from '@/lib/mapSheet/maskRings'
import {
  surfaceCamera,
  surfaceDepth,
  visibleSegment,
  type SurfaceCamera,
  type SurfaceMesh,
  type Vec3,
} from './surfaceProjection'
import {
  believableSkyline,
  fitSkyline,
  skylineRank,
  MIN_SKYLINE_COLUMNS,
  readPhotoSkyline,
  SKYLINE_READERS,
  terrainLinesAt,
  type Pixels,
  type ProfilePoint,
  type SkylineFit,
} from './skylineFit'
import { normalizeBearing } from './photoPose'
import { refineAngles } from './refineAngles'

export type FeatureKind = 'window' | 'door' | 'railing' | 'corner' | 'roofline'
export type FeatureEdge = { kind: FeatureKind; id: number; a: Vec3; b: Vec3 }
type Line = { x: number; y: number; u: number; v: number }
type Projected = Line & Pick<FeatureEdge, 'kind' | 'id'> & { jamb: boolean }
export type FacadeRequest = {
  mesh: SurfaceMesh
  view: SurfaceCamera
  pixels: Pixels
  edges: FeatureEdge[]
  reference?: FeatureEdge[]
}
export type WallRequest = { mesh: SurfaceMesh; views: (SurfaceCamera | null)[]; point: Vec3 }

export function wallPhotos({ mesh, views, point }: WallRequest) {
  return views.flatMap((view, i) => {
    if (!view) return []
    const camera = surfaceCamera(view)
    const [x, y, d] = camera.pixel(camera.transform(...point))
    if (!(d > 0 && x >= 0 && x < view.pose.width && y >= 0 && y < view.pose.height)) return []
    return camera.visible(surfaceDepth(mesh, view), x, y, d, 0.22) ? [i] : []
  })
}

function clip(x: number, y: number, u: number, v: number, w: number, h: number) {
  let lo = 0,
    hi = 1
  for (const [a, b, max] of [
    [x, u, w],
    [y, v, h],
  ]) {
    if (Math.max(a, b) < 0 || Math.min(a, b) >= max) return
    if (a === b) continue
    const t = -a / (b - a),
      s = (max - a) / (b - a)
    lo = Math.max(lo, Math.min(t, s))
    hi = Math.min(hi, Math.max(t, s))
  }
  if (hi > lo) return { lo, hi }
}

// Split each edge at occlusions. A distant wall can be visible through
// one courtyard opening and hidden by a nearer wing in the same picture.
export function project(edges: FeatureEdge[], view: SurfaceCamera, depth: Float32Array) {
  const camera = surfaceCamera(view)
  const { width, height } = view.pose
  const projected: Projected[] = []
  for (const { a, b, id, kind } of edges) {
    const ends = visibleSegment(camera.transform(...a), camera.transform(...b))
    if (!ends) continue
    const [x, y, d] = camera.pixel(ends[0]),
      [u, v, e] = camera.pixel(ends[1])
    const bounds = clip(x, y, u, v, width, height)
    if (!bounds) continue
    const { lo, hi } = bounds
    const len = Math.hypot(x - u, y - v)
    const steps = Math.ceil(((hi - lo) * len) / 1.5)
    if (steps < 3) continue
    let start = -1,
      last = -1
    for (let i = 0; i <= steps + 1; i++) {
      const t = lo + ((hi - lo) * i) / steps
      const z = 1 / ((1 - t) / d + t / e)
      if (
        i <= steps &&
        camera.visible(depth, x + (u - x) * t, y + (v - y) * t, z, kind === 'window' || kind === 'door' ? 0.6 : 0.32)
      ) {
        if (start < 0) start = t
        last = t
      } else if (start >= 0) {
        if ((last - start) * len >= 4)
          projected.push({
            x: x + (u - x) * start,
            y: y + (v - y) * start,
            u: x + (u - x) * last,
            v: y + (v - y) * last,
            kind,
            id,
            jamb: Math.abs(a[1] - b[1]) > 0.01,
          })
        start = -1
      }
    }
  }
  return projected
}

// A long jamb can survive even when the frame is almost edge-on or
// clipped. Require a transverse edge and two distinguishable jambs. Use
// perpendicular separation in image space so camera roll does not matter.
export function unresolvedFrames(lines: Projected[]) {
  const frames = new Map<number, Projected[]>()
  for (const line of lines) {
    if (line.kind !== 'window' && line.kind !== 'door') continue
    const group = frames.get(line.id) ?? []
    if (Math.hypot(line.u - line.x, line.v - line.y) >= 8) group.push(line)
    frames.set(line.id, group)
  }
  const unresolved = new Set<number>()
  for (const [id, group] of frames) {
    const jambs = group.filter((l) => l.jamb)
    // Two 3 px search neighbourhoods must not overlap. Splits of a
    // single jamb lie on the same line, so cannot satisfy this test.
    const distinct = jambs.some(({ x, y, u, v }) => {
      const length = Math.hypot(u - x, v - y)
      const distance = (a: number, b: number) => Math.abs((a - x) * (v - y) - (b - y) * (u - x)) / length
      return jambs.some((l) => Math.min(distance(l.x, l.y), distance(l.u, l.v)) >= 8)
    })
    if (!distinct || !group.some((l) => !l.jamb)) unresolved.add(id)
  }
  return unresolved
}

/** How strongly each place of a photo is an edge across a direction, and its long straight edges. */
export function imageEdges({ data, width: w, height: h }: Pixels) {
  const luma = new Float32Array(w * h),
    dx = new Float32Array(w * h),
    dy = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) luma[i] = 0.3 * data[4 * i] + 0.59 * data[4 * i + 1] + 0.11 * data[4 * i + 2]
  for (let i = w + 1; i < w * (h - 1) - 1; i++) {
    if (i % w === 0 || i % w === w - 1) continue
    dx[i] = luma[i + 1] - luma[i - 1]
    dy[i] = luma[i + w] - luma[i - w]
  }
  function strength(x: number, y: number, nx: number, ny: number) {
    if (x < 1 || x >= w - 1 || y < 1 || y >= h - 1) return 0
    const i = Math.floor(y) * w + Math.floor(x)
    const facing = Math.abs(nx * dx[i] + ny * dy[i])
    const across = Math.abs(ny * dx[i] - nx * dy[i])
    return Math.min(1, Math.max(0, (facing - 1.3 * across - 7) / 24))
  }
  // Independently trace long straight photo edges on visible surfaces.
  // Vote in angle/distance bins around each gradient, then require a
  // continuous run. Shadows, mullions and vegetation remain possible.
  function extras(depth: Float32Array, lines: Line[]) {
    const covered = new Uint8Array(w * h)
    function mark({ x, y, u, v }: Line) {
      const n = Math.ceil(Math.hypot(u - x, v - y))
      for (let j = 0; j <= n; j++) {
        const a = Math.floor(x + ((u - x) * j) / n),
          b = Math.floor(y + ((v - y) * j) / n)
        for (let r = Math.max(0, b - 5); r <= Math.min(h - 1, b + 5); r++)
          covered.fill(1, r * w + Math.max(0, a - 5), r * w + Math.min(w, a + 6))
      }
    }
    lines.forEach(mark)
    const size = Math.ceil(Math.hypot(w, h)) + 1
    const bins = 90
    const angles = Array.from({ length: bins }, (_, i) => ({
      nx: Math.cos((i * Math.PI) / bins),
      ny: Math.sin((i * Math.PI) / bins),
    }))
    const votes = new Uint16Array(bins * 2 * size)
    for (let i = 0; i < w * h; i++) {
      if (!depth[i] || covered[i] || dx[i] ** 2 + dy[i] ** 2 < 28 ** 2) continue
      const angle = Math.round((Math.atan2(dy[i], dx[i]) * bins) / Math.PI)
      const x = (i % w) + 0.5,
        y = Math.floor(i / w) + 0.5
      for (let j = -5; j <= 5; j++) {
        const k = (angle + j + 2 * bins) % bins
        const { nx, ny } = angles[k]
        votes[(2 * k + 1) * size + Math.round(nx * x + ny * y)]++
      }
    }
    const peaks: number[] = []
    for (let i = 0; i < votes.length; i++) if (votes[i] >= Math.max(14, w * 0.045)) peaks.push(i)
    const out: Line[] = []
    for (const k of peaks.sort((a, b) => votes[b] - votes[a]).slice(0, 150)) {
      const { nx, ny } = angles[Math.floor(k / (2 * size))]
      const d = (k % (2 * size)) - size
      let start = -Infinity,
        last = -Infinity,
        count = 0
      for (let t = -size; t <= size + 5; t++) {
        const x = nx * d - ny * t,
          y = ny * d + nx * t
        const i = Math.floor(y) * w + Math.floor(x)
        if (depth[i] && !covered[i] && strength(x, y, nx, ny) > 0.4) {
          if (!count) start = t
          last = t
          count++
        } else if (count && t - last > 3) {
          if (last - start >= Math.max(18, w * 0.065) && count >= (last - start) * 0.64) {
            const line = {
              x: nx * d - ny * start,
              y: ny * d + nx * start,
              u: nx * d - ny * last,
              v: ny * d + nx * last,
            }
            out.push(line)
            mark(line)
            if (out.length >= 24) return out
          }
          count = 0
        }
      }
    }
    return out
  }
  return { strength, extras }
}

export function checkFacade({ mesh, view, pixels, edges, reference = [] }: FacadeRequest) {
  const walls = new Uint8Array(view.pose.width * view.pose.height)
  const depth = surfaceDepth(mesh, view, walls)
  const { strength, extras } = imageEdges(pixels)
  const projected = project(edges, view, depth)
  const unresolved = unresolvedFrames(projected)
  const adjusted = new Set(reference.map((e) => e.id))
  const samples = projected.map(({ x, y, u, v, kind, id }) => {
    const len = Math.hypot(u - x, v - y),
      n = Math.max(4, Math.ceil(len / 2))
    const nx = (y - v) / len,
      ny = (u - x) / len
    const support = (a: number, b: number) => {
      let score = 0
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n
        score += strength(x + t * (u - x) + a, y + t * (v - y) + b, nx, ny)
      }
      return score / n
    }
    let offset = 0,
      best = support(0, 0)
    for (let r = 1; r <= 6; r++)
      for (const d of [r, -r]) {
        const value = support(d * nx, d * ny) - 0.038 * r
        if (value > best) {
          best = value
          offset = d
        }
      }
    return { x, y, u, v, kind, id, nx, ny, len, offset, support, best }
  })
  // Bounded angular refinement only. Split by element, so other sides of
  // a window used to fit the camera cannot also validate the correction.
  const { focalPx, bearing, pitch } = view.pose
  const camera = surfaceCamera(view)
  const fitPoints = samples
    // Eaves, parapets and top slabs have uneven coverage. They are
    // inspection overlays only, never controls or independent checks.
    .filter((s) => s.kind !== 'roofline' && s.len >= 9 && !unresolved.has(s.id) && !adjusted.has(s.id))
    .map((s) => ({
      group: Math.abs(s.id) % 3,
      vertical: Math.abs(s.nx) > 0.7,
      rays: [0.14, 0.38, 0.62, 0.86].map((t) => camera.point(s.x + t * (s.u - s.x), s.y + t * (s.v - s.y), 10)),
      nx: s.nx,
      ny: s.ny,
    }))
  const train = fitPoints.filter((s) => s.group),
    test = fitPoints.filter((s) => !s.group)
  function evaluate(points: typeof train, b: number, p: number) {
    const lens = surfaceCamera({ ...view, pose: { ...view.pose, bearing: bearing + b, pitch: pitch + p } })
    let sum = 0
    for (const { rays, nx, ny } of points) {
      for (const ray of rays) {
        const [x, y] = lens.pixel(lens.transform(...ray))
        sum += strength(x, y, nx, ny)
      }
    }
    return sum / (points.length * 4)
  }
  let refinement: { bearing: number; pitch: number; before: number; after: number } | undefined
  if (train.length >= 8 && test.length >= 4 && train.some((s) => s.vertical) && train.some((s) => !s.vertical)) {
    const range = Math.min(1.5, 300 / focalPx)
    const result = refineAngles((b, p) => ({ value: evaluate(train, b, p), mean: Math.hypot(b, p) }), range, range)
    const before = evaluate(test, 0, 0),
      after = evaluate(test, result.bearing, result.pitch)
    if (
      after > before + 0.045 &&
      after > 0.18 &&
      result.value > evaluate(train, 0, 0) + 0.03 &&
      Math.abs(pitch + result.pitch) < 85
    )
      refinement = { bearing: normalizeBearing(bearing + result.bearing), pitch: pitch + result.pitch, before, after }
  }
  const lines = samples.map(({ x, y, u, v, kind, id, offset, best, nx, ny }) => ({
    x,
    y,
    u,
    v,
    id,
    kind,
    offset,
    unresolved: unresolved.has(id),
    adjusted: adjusted.has(id),
    supported: best >= 0.29 && Math.abs(offset) <= 3,
    detected:
      best >= 0.29 ? { x: x + nx * offset, y: y + ny * offset, u: u + nx * offset, v: v + ny * offset } : undefined,
  }))
  // Trace the same nearest surfaces used for edge checks, including courtyards
  // and gaps at the frame edge. Visual Quality uses these rings for its class pass.
  const { width, height } = view.pose
  const silhouette = maskRings({ width, height, codes: depth }, (d) => d > 0, 0.4, 0.7)
  return {
    depth,
    silhouette,
    wallSilhouette: maskRings({ width, height, codes: walls }, (v) => v > 0, 0.4, 0.7),
    lines,
    reference: project(reference, view, depth),
    extra: edges.length ? extras(depth, lines) : [],
    refinement,
  }
}
export type FacadeResult = ReturnType<typeof checkFacade>

export type HorizonCheck = { profile: ProfilePoint[]; pixels: Pixels; pose: SurfaceCamera['pose'] }

/** Check a specific camera. Keep the terrain and the roof projections on
 * that same camera, including its lens and roll. An agreement count alone
 * cannot resolve competing directions or move a saved viewpoint. */
export function checkHorizon({ profile, pixels, pose }: HorizonCheck) {
  const columns = Array.from({ length: pixels.width }, (_, i) => i + 0.5)
  const canopyMeters = 25
  const lines = terrainLinesAt(pose, profile, columns, canopyMeters)
  let best: SkylineFit | null = null
  for (const reader of SKYLINE_READERS) {
    const skyline = readPhotoSkyline(pixels, reader)
    if (!believableSkyline(pixels, skyline)) continue
    const fit = fitSkyline(pose, profile, skyline, { bearingRange: 0, pitchRange: 0, canopyMeters })
    if (fit && (!best || skylineRank(fit) > skylineRank(best))) best = fit
  }
  return { lines, fit: best && best.agreeing >= MIN_SKYLINE_COLUMNS ? best : null }
}
