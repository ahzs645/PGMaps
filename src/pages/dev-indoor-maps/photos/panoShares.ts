/**
 * A place in the part of a panorama that is seen, and the same place in its whole picture. A note is kept by the whole
 * picture, so it stays on its spot while one looks around. No DOM.
 */
import { cameraAxes, lensCentre, type PhotoPose } from '@/lib/photoMatching/photoPose'
import type { CameraAngles } from '@/components/photo-matching/photoScene'
import type { Share } from './fixes'

type Vec3 = readonly [number, number, number]
const along = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const mixed = (axes: ReturnType<typeof cameraAxes>, [x, y, z]: Vec3): Vec3 =>
  [0, 1, 2].map((i) => axes.right[i] * x + axes.down[i] * y + axes.forward[i] * z) as unknown as Vec3
const parts = (axes: ReturnType<typeof cameraAxes>, way: Vec3): Vec3 => [
  along(axes.right, way),
  along(axes.down, way),
  along(axes.forward, way),
]

/** `facing` is the panorama's own camera, whose bearing is the middle of its picture; `look` is what is seen of it. */
export function wholeShare(look: PhotoPose, facing: CameraAngles, [x, y]: Share): Share {
  const [cx, cy] = lensCentre(look)
  const way = mixed(cameraAxes(look), [(x * look.width - cx) / look.focalPx, (y * look.height - cy) / look.focalPx, 1])
  const [right, down, ahead] = parts(cameraAxes(facing), way)
  return [0.5 + Math.atan2(right, ahead) / (2 * Math.PI), 0.5 + Math.atan2(down, Math.hypot(right, ahead)) / Math.PI]
}

/** The way back. None for what is behind the one who looks. */
export function seenShare(look: PhotoPose, facing: CameraAngles, [x, y]: Share): Share | undefined {
  const [across, down] = [(x - 0.5) * 2 * Math.PI, (y - 0.5) * Math.PI]
  const way = mixed(cameraAxes(facing), [
    Math.sin(across) * Math.cos(down),
    Math.sin(down),
    Math.cos(across) * Math.cos(down),
  ])
  const [u, v, ahead] = parts(cameraAxes(look), way)
  if (ahead < 0.05) return
  const [cx, cy] = lensCentre(look)
  return [(cx + (u * look.focalPx) / ahead) / look.width, (cy + (v * look.focalPx) / ahead) / look.height]
}
