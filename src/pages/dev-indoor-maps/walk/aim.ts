/** What is under a finger in the first-person view: the first surface that a line from the eye meets. No DOM. */
import { cameraAxes } from '@/lib/photoMatching/photoPose'
import type { Place } from './footing'
import type { Solid } from './solid'
import type { Looking } from './walker'

/** The way that a place in the picture is seen in, as a line one metre long. `at` is shares from the left and top. */
export function aimed({ bearing, pitch }: Looking, at: { x: number; y: number }, aspect: number, fov: number): Place {
  const { right, down, forward } = cameraAxes({ bearing, pitch, roll: 0 })
  const up = Math.tan((fov * Math.PI) / 360)
  const [u, v] = [(2 * at.x - 1) * up * aspect, (2 * at.y - 1) * up]
  const [east, north, high] = forward.map((value, k) => value + u * right[k] + v * down[k])
  const size = Math.hypot(east, north, high)
  return [east / size, high / size, -north / size]
}

/** Where a line from the eye first meets a surface, and the way into it. Glass is looked through, as in a photo. */
export function firstHit(
  parts: readonly Pick<Solid, 'positions' | 'indices' | 'clear'>[],
  [ex, ey, ez]: Place,
  [dx, dy, dz]: Place,
  farthest = 650,
): { at: Place; facing: Place } | undefined {
  let near = farthest
  let normal: Place | undefined
  for (const { positions: p, indices, clear } of parts) {
    if (clear) continue
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
      const [ax, ay, az] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]]
      const [bx, by, bz] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
      const [hx, hy, hz] = [dy * bz - dz * by, dz * bx - dx * bz, dx * by - dy * bx]
      const size = ax * hx + ay * hy + az * hz
      if (Math.abs(size) < 1e-12) continue
      const [sx, sy, sz] = [ex - p[a], ey - p[a + 1], ez - p[a + 2]]
      const u = (sx * hx + sy * hy + sz * hz) / size
      if (u < 0 || u > 1) continue
      const [qx, qy, qz] = [sy * az - sz * ay, sz * ax - sx * az, sx * ay - sy * ax]
      const v = (dx * qx + dy * qy + dz * qz) / size
      if (v < 0 || u + v > 1) continue
      const far = (bx * qx + by * qy + bz * qz) / size
      if (far < 0.08 || far >= near) continue
      near = far
      normal = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx]
    }
  }
  if (!normal) return
  const [nx, ny, nz] = normal
  const size = Math.hypot(nx, ny, nz) * (nx * dx + ny * dy + nz * dz < 0 ? -1 : 1)
  return { at: [ex + dx * near, ey + dy * near, ez + dz * near], facing: [nx / size, ny / size, nz / size] }
}
