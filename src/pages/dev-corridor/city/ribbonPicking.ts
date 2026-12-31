import { MathUtils, Matrix4, Vector4, type Mesh, type PerspectiveCamera } from 'three'
import type { XY, Utility } from './sceneData'
import { clamp, type View } from './cityModel'

/** The same 1.5% visibility cutoff as the ribbon fragment shader.
 * smoothstep(0, 1, 0.9275) is just below .985. */
const fadeEnd = 0.9275

/** The display horizon in terrain.ts, shared by buildings, markers, the sheet and mains. */
export const horizonEnd = (distance: number) => Math.max(distance * 2.3, 1520)

/** Each network ribbon has two vertices per end. Test the actual visible
 * projected centreline, including where a run crosses the lens edge. A
 * ground-ray offset alone gives a wrong answer on hills and at low pitch. */
export function ribbonPicking(ribbons: { kind: Utility; mesh: Mesh }[]) {
  const matrix = new Matrix4()
  const a = new Vector4(),
    b = new Vector4(),
    start = new Vector4(),
    end = new Vector4()
  const layers = ribbons.map(({ kind, mesh }) => ({
    kind,
    position: mesh.geometry.getAttribute('position'),
    info: mesh.geometry.getAttribute('info'),
  }))
  return (
    camera: PerspectiveCamera,
    width: number,
    height: number,
    distance: number,
    p: XY,
    view: View,
    lens: XY,
    limit: number,
  ) => {
    if (view.mode === 'surface') return -1
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    const soft = Math.max(distance * 1.05, 280)
    const horizon = horizonEnd(distance)
    const far = Math.min(camera.far, soft + fadeEnd * (horizon - soft))
    const radius = view.radius * (0.86 + 0.14 * fadeEnd)
    const r2 = radius * radius
    let best = limit * limit,
      index = -1
    for (const { kind, position, info } of layers) {
      if (!view.shown[kind]) continue
      for (let i = 0; i < position.count; i += 4) {
        // Match the vertex shader's inclusive installation cutoff. Undated runs encode year zero.
        if (view.installed !== null && info.getW(i) > view.installed) continue
        const x = position.getX(i),
          z = position.getZ(i)
        const x1 = position.getX(i + 2),
          z1 = position.getZ(i + 2)
        let lo = 0,
          hi = 1
        // Clip in the horizontal plane before projection. A long segment can
        // pass through the opening with both ends hidden outside it.
        if (view.mode === 'lens') {
          const ox = x - lens[0],
            oz = z - lens[1],
            dx = x1 - x,
            dz = z1 - z
          const length2 = dx * dx + dz * dz
          if (!length2) continue
          const t = -(ox * dx + oz * dz) / length2
          const half2 = (r2 - (ox + t * dx) ** 2 - (oz + t * dz) ** 2) / length2
          if (half2 <= 0) continue
          const half = Math.sqrt(half2)
          lo = Math.max(0, t - half)
          hi = Math.min(1, t + half)
          if (hi <= lo) continue
        }
        a.set(x, position.getY(i), z, 1).applyMatrix4(matrix)
        b.set(x1, position.getY(i + 2), z1, 1).applyMatrix4(matrix)
        // Clip before the divide so segments behind the eye are never mirrored.
        if (Math.max(a.w, b.w) < camera.near || Math.min(a.w, b.w) > far) continue
        if (b.w !== a.w) {
          const nearT = (camera.near - a.w) / (b.w - a.w),
            farT = (far - a.w) / (b.w - a.w)
          lo = Math.max(lo, Math.min(nearT, farT))
          hi = Math.min(hi, Math.max(nearT, farT))
          if (hi <= lo) continue
        }
        start.lerpVectors(a, b, lo)
        end.lerpVectors(a, b, hi)
        const ax = ((1 + start.x / start.w) * width) / 2,
          ay = ((1 - start.y / start.w) * height) / 2
        const dx = ((1 + end.x / end.w) * width) / 2 - ax,
          dy = ((1 - end.y / end.w) * height) / 2 - ay
        const u = clamp(((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1)
        const d2 = (ax + u * dx - p[0]) ** 2 + (ay + u * dy - p[1]) ** 2
        if (d2 < best) {
          // The shader discards on the product of both fades. Recover the
          // world parameter from the screen fraction on the clipped segment.
          if (view.mode === 'lens' && Math.max(start.w, end.w) > soft) {
            const t = lo + (hi - lo) * ((u * start.w) / ((1 - u) * end.w + u * start.w))
            const r = Math.hypot(x + t * (x1 - x) - lens[0], z + t * (z1 - z) - lens[1])
            const opening = 1 - MathUtils.smoothstep(r, view.radius * 0.86, view.radius)
            const fade = 1 - MathUtils.smoothstep(a.w + t * (b.w - a.w), soft, horizon)
            if (opening * fade < 0.015) continue
          }
          index = info.getZ(i)
          best = d2
        }
      }
    }
    return index
  }
}
