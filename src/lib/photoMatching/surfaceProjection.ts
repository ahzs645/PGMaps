import { cameraAxes, lensCentre, type PhotoPose } from './photoPose'

export type Vec3 = [number, number, number]
export type SurfaceMesh = { positions: Float32Array; indices: Uint32Array }
export type SurfaceCamera = { eye: Vec3; pose: PhotoPose }
export type FrameSize = { width: number; height: number }

export function resizedCamera<T extends PhotoPose>(camera: T, { width, height }: FrameSize): T {
  return { ...camera, width, height, focalPx: (camera.focalPx * width) / camera.width }
}

// Local meshes use east/up/south. The shared photo camera uses east/north/up.
// The preview is rectilinear, as is the perspective rendered by the engine.
export function surfaceCamera({ eye, pose }: SurfaceCamera) {
  const { width, height, focalPx: f } = pose
  const [cx, cy] = lensCentre(pose)
  const { right, down, forward } = cameraAxes(pose)
  function transform(x: number, y: number, z: number): Vec3 {
    const dx = x - eye[0],
      dy = y - eye[1],
      dz = z - eye[2]
    const along = (axis: Vec3) => axis[0] * dx - axis[1] * dz + axis[2] * dy
    return [along(right), along(down), along(forward)]
  }
  function pixel([x, y, z]: Vec3): Vec3 {
    return [cx + (f * x) / z, cy + (f * y) / z, z]
  }
  function point(x: number, y: number, d: number): Vec3 {
    const axis = (i: number) => d * (forward[i] + (right[i] * (x - cx)) / f + (down[i] * (y - cy)) / f)
    return [eye[0] + axis(0), eye[1] + axis(2), eye[2] - axis(1)]
  }
  function sample(depth: Float32Array, x: number, y: number) {
    if (!(x >= 0 && y >= 0 && x < width && y < height)) return null
    const d = depth[Math.floor(y) * width + Math.floor(x)]
    return d > 0 && Number.isFinite(d) ? point(x, y, d) : null
  }
  function visible(depth: Float32Array, x: number, y: number, d: number, tolerance = 0.35) {
    if (!(d >= near && x >= 0 && x < width && y >= 0 && y < height)) return false
    // Silhouettes can be a pixel outside the triangle, especially on a rail.
    const i = Math.floor(x),
      j = Math.floor(y)
    for (let v = Math.max(0, j - 1); v <= Math.min(height - 1, j + 1); v++)
      for (let u = Math.max(0, i - 1); u <= Math.min(width - 1, i + 1); u++) {
        const hit = depth[v * width + u]
        if (hit > 0 && Math.abs(hit - d) <= tolerance + 0.006 * d) return true
      }
    return false
  }
  return { transform, pixel, point, sample, visible }
}

const near = 0.1
function cut(a: Vec3, b: Vec3): Vec3 {
  const t = (near - a[2]) / (b[2] - a[2])
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, near]
}
export function visibleSegment(a: Vec3, b: Vec3): [Vec3, Vec3] | null {
  if (a[2] < near && b[2] < near) return null
  return [a[2] < near ? cut(a, b) : a, b[2] < near ? cut(a, b) : b]
}

/** Forward depth, metres at pixel centres. Zero is unobserved. Clip in
 * camera space before projecting so crossing the near plane cannot paint
 * an entire panel behind the camera. Interpolate reciprocal depth. */
export function surfaceDepth({ positions, indices }: SurfaceMesh, view: SurfaceCamera, walls?: Uint8Array) {
  // Classify the *winning* triangle. Dropping roofs before depth testing
  // would reveal walls through an opaque roof.
  function isWall(i: number) {
    const a = indices[i] * 3,
      b = indices[i + 1] * 3,
      c = indices[i + 2] * 3
    const u = positions[b] - positions[a],
      v = positions[b + 1] - positions[a + 1],
      w = positions[b + 2] - positions[a + 2]
    const x = positions[c] - positions[a],
      y = positions[c + 1] - positions[a + 1],
      z = positions[c + 2] - positions[a + 2]
    const up = w * x - u * z
    return Math.abs(up) < 0.3 * Math.hypot(v * z - w * y, up, u * y - v * x)
  }
  let wall = 0
  const { width, height } = view.pose
  const { transform, pixel } = surfaceCamera(view)
  const buffer = new Float32Array(width * height)
  const verts: Vec3[] = []
  for (let i = 0; i < positions.length; i += 3) verts.push(transform(positions[i], positions[i + 1], positions[i + 2]))
  function raster(a: Vec3, b: Vec3, c: Vec3) {
    const [x, y, z] = pixel(a),
      [u, v, w] = pixel(b),
      [p, q, r] = pixel(c)
    const left = Math.max(0, Math.ceil(Math.min(x, u, p) - 0.5)),
      right = Math.min(width - 1, Math.floor(Math.max(x, u, p) - 0.5))
    const top = Math.max(0, Math.ceil(Math.min(y, v, q) - 0.5)),
      bottom = Math.min(height - 1, Math.floor(Math.max(y, v, q) - 0.5))
    const det = (u - x) * (q - y) - (p - x) * (v - y)
    if (left > right || top > bottom || Math.abs(det) < 1e-8) return
    for (let j = top; j <= bottom; j++) {
      const dy = j + 0.5 - y
      for (let i = left; i <= right; i++) {
        const dx = i + 0.5 - x
        const t = (dx * (q - y) - dy * (p - x)) / det,
          s = (dy * (u - x) - dx * (v - y)) / det
        if (t < -1e-7 || s < -1e-7 || s + t > 1.0000001) continue
        const d = 1 / ((1 - t - s) / z + t / w + s / r)
        const k = j * width + i
        if (!buffer[k] || buffer[k] > d) {
          buffer[k] = d
          if (walls) walls[k] = wall
        }
      }
    }
  }
  for (let i = 0; i < indices.length; i += 3) {
    if (walls) wall = isWall(i) ? 1 : 0
    const a = verts[indices[i]],
      b = verts[indices[i + 1]],
      c = verts[indices[i + 2]]
    if (a[2] >= near && b[2] >= near && c[2] >= near) raster(a, b, c)
    else if (a[2] >= near || b[2] >= near || c[2] >= near) {
      const polygon: Vec3[] = []
      let prev = c
      for (const v of [a, b, c]) {
        if (v[2] >= near !== prev[2] >= near) polygon.push(cut(prev, v))
        if (v[2] >= near) polygon.push(v)
        prev = v
      }
      for (let k = 2; k < polygon.length; k++) raster(polygon[0], polygon[k - 1], polygon[k])
    }
  }
  return buffer
}

/** Keep the foreground clip on the same rays through a turn or lens change
 * until the worker supplies the newly revealed parts of the scene. A move
 * to another eye needs fresh visibility. This preview never scores a fit. */
export function turnSilhouette(rings: [number, number][][], from: PhotoPose, to: PhotoPose) {
  if (from.lng !== to.lng || from.lat !== to.lat || from.altitudeMeters !== to.altitudeMeters) return []
  const eye: Vec3 = [0, 0, 0]
  const before = surfaceCamera({ pose: from, eye })
  const after = surfaceCamera({ pose: to, eye })
  const moved: [number, number][][] = []
  for (const ring of rings) {
    const points: [number, number][] = []
    for (const [x, y] of ring) {
      const ray = after.transform(...before.point(x, y, 1))
      if (ray[2] < 0.05) break
      const [u, v] = after.pixel(ray)
      points.push([u, v])
    }
    if (points.length === ring.length) moved.push(points)
  }
  return moved
}
