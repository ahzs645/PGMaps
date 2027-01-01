/**
 * Lines of a local model as a photo's camera sees them: projected, cut at the camera's own plane, and made into points
 * close enough together that a line can be parted where something hides it. They go on to `projectedPaths`.
 *
 * The model is in the local metres of `surfaceProjection.ts`: x east, y up, z south. Free of DOM access.
 */
import type { ProjectedPoint } from './photoOverlay'
import { lensCentre } from './photoPose'
import { surfaceCamera, visibleSegment, type SurfaceCamera, type Vec3 } from './surfaceProjection'

/** Many lines as two lists, which a worker hands over without a copy. */
export interface LineList {
  /** Three numbers a point. */
  points: Float32Array
  /** For each line, the number of the point after its last. */
  ends: Uint32Array
}

export function lineList(lines: Iterable<readonly (readonly number[])[]>): LineList {
  const points: number[] = []
  const ends: number[] = []
  for (const line of lines) {
    if (line.length < 2) continue
    for (const point of line) points.push(point[0], point[1], point[2])
    ends.push(points.length / 3)
  }
  return { points: Float32Array.from(points), ends: Uint32Array.from(ends) }
}

export interface LineView extends SurfaceCamera {
  /** Metres that the whole list is moved up by, as where it is drawn. */
  lift?: number
  /** Metres from the camera past which a line is not drawn. */
  reach?: number
  /** Pixels between two points of a line. */
  step?: number
}

/** Points on one straight piece, however near the camera it goes by. */
const MOST = 1500

/** Each line that may be in the picture, in its pixels. A null is where it goes behind the camera. */
export function* linesInView(
  { points: p, ends }: LineList,
  { eye, pose, lift = 0, reach = Infinity, step = 8 }: LineView,
): Generator<{ points: (ProjectedPoint | null)[] }> {
  const { transform, pixel } = surfaceCamera({ eye, pose })
  const { width, height } = pose
  const [cx, cy] = lensCentre(pose)
  /** Both ends past the same side of the picture. */
  const outside = (a: Vec3, b: Vec3) =>
    (a[0] < 0 && b[0] < 0) ||
    (a[1] < 0 && b[1] < 0) ||
    (a[0] > width && b[0] > width) ||
    (a[1] > height && b[1] > height)
  let from = 0
  for (const end of ends) {
    const line: (ProjectedPoint | null)[] = []
    let before: Vec3 | undefined
    for (let i = from; i < end; i++) {
      const here = transform(p[3 * i], p[3 * i + 1] + lift, p[3 * i + 2])
      const last = before
      before = here
      if (!last) continue
      const cut = visibleSegment(last, here)
      if (!cut || Math.min(Math.hypot(...last), Math.hypot(...here)) > reach) {
        if (line.length) line.push(null)
        continue
      }
      const [a, b] = [pixel(cut[0]), pixel(cut[1])]
      if (outside(a, b)) {
        if (line.length) line.push(null)
        continue
      }
      // Even steps on the picture. One over the depth is what goes evenly there.
      const count = Math.min(MOST, Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)))
      const [n, m] = [1 / a[2], 1 / b[2]]
      const [r, s] = [Math.hypot(...cut[0]) * n, Math.hypot(...cut[1]) * m]
      const joins = line.length && line[line.length - 1] && cut[0] === last
      for (let k = joins ? 1 : 0; k <= count; k++) {
        const t = k / count
        const x = a[0] + (b[0] - a[0]) * t
        const y = a[1] + (b[1] - a[1]) * t
        // Straight from the camera: the depth, by how far off the middle the point is.
        const depth = 1 / (n + (m - n) * t)
        const stretch = Math.hypot(1, (x - cx) / pose.focalPx, (y - cy) / pose.focalPx)
        line.push({ x, y, range: k === 0 ? r / n : k === count ? s / m : depth * stretch })
      }
      if (cut[1] !== here) line.push(null)
    }
    from = end
    if (line.length > 1) yield { points: line }
  }
}
