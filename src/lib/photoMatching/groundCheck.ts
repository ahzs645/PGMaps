/**
 * Whether a solved camera is somewhere a camera could be. Points can fit a photo to a few pixels from a place under the
 * ground: moving back and down looks much like a narrower lens. The error alone does not show it.
 *
 * Each place gives its own floor: terrain, a survey of the ground, or a storey indoors. Free of DOM and network access.
 */
export type FloorHeight = (at: readonly [lng: number, lat: number]) => number | null | undefined

/** Metres the camera is under its floor, past what the floor's own height may be out by. Null when it is not, or not known. */
export function metresBelowFloor(
  camera: { lng: number; lat: number; altitudeMeters: number },
  floor: FloorHeight,
  margin: number,
): number | null {
  const height = floor([camera.lng, camera.lat])
  if (height == null || !Number.isFinite(height)) return null
  const below = height - camera.altitudeMeters
  return below > margin ? below : null
}
