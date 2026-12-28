/**
 * A drag on the picture as a turned camera: what is drawn under the pointer follows it, or, turning, the picture rolls
 * about its centre. Free of DOM access.
 */
import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import { alignPixel, rollAbout, screenAngle, wrapSigned } from '@/lib/photoMatching/skylineAlign'

import type { CameraAngles } from './photoScene'

export type FramePoint = { x: number; y: number }

/** Degrees clockwise a drag turns the picture about its centre. */
export const dragTurn = (size: { width: number; height: number }, from: FramePoint, to: FramePoint) => {
  const centre = { x: size.width / 2, y: size.height / 2 }
  return wrapSigned(screenAngle(centre, to) - screenAngle(centre, from))
}

/** The camera after a drag between two of the photo's pixels; null when no camera looks that way. */
export function draggedCamera(
  camera: PhotoPose,
  from: FramePoint,
  to: FramePoint,
  { roll = false }: { roll?: boolean } = {},
): CameraAngles | null {
  if (!roll) return alignPixel(camera, from, to)
  return rollAbout(camera, { x: camera.width / 2, y: camera.height / 2 }, dragTurn(camera, from, to))
}

/** A picture moved as the drag would move the view, until the view is drawn again. */
export const dragPreview = (
  size: { width: number; height: number },
  from: FramePoint,
  to: FramePoint,
  { roll = false }: { roll?: boolean } = {},
) =>
  roll
    ? `rotate(${dragTurn(size, from, to)}deg)`
    : `translate(${((to.x - from.x) / size.width) * 100}%, ${((to.y - from.y) / size.height) * 100}%)`
