/**
 * Which open photo each camera in a file belongs to. A camera names its photo; it is taken only when exactly one open
 * photo has that name, and a photo takes one camera. Every screen that opens a camera file asks here, so a file saved
 * by one opens in another.
 *
 * Free of DOM and network access.
 */
import { matchedCameraNamesPhoto, type MatchedCamera } from './matchedCamera'

export type CameraAssignment = {
  /** The camera for a photo, by the photo's place in `names`. */
  assigned: Map<number, MatchedCamera>
  /** Cameras with no photo here. */
  left: MatchedCamera[]
}

export function assignCameras(
  cameras: readonly MatchedCamera[],
  names: readonly string[],
  {
    lone,
    usable = () => true,
  }: {
    /** The photo a file's only camera goes to when its name settles nothing: the open one. */
    lone?: (camera: MatchedCamera) => number | null
    /** Whether the scene reaches this camera. */
    usable?: (camera: MatchedCamera) => boolean
  } = {},
): CameraAssignment {
  const assigned = new Map<number, MatchedCamera>()
  const left: MatchedCamera[] = []
  for (const camera of cameras) {
    const named = names.flatMap((name, i) => (matchedCameraNamesPhoto(camera, name) ? [i] : []))
    const at = named.length === 1 ? named[0] : cameras.length === 1 ? (lone?.(camera) ?? null) : null
    if (at === null || assigned.has(at) || !usable(camera)) left.push(camera)
    else assigned.set(at, camera)
  }
  return { assigned, left }
}
