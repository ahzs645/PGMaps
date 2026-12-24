/**
 * The street lights, stairs, ramps and shelters as a drawing in a photo's own frame, to pair points with: a lamp stands
 * alone against the sky where a wall does not. Kept apart from the buildings, whose edges and walls the checks measure.
 * Free of DOM access.
 */
import type { PhotoFrame } from './campusPhoto'
import { mercator } from './mercator'
import { standingVertices } from './outdoorPieces'
import standingGrounds from './standing-grounds.json'

export function outdoorDrawing(frame: PhotoFrame) {
  const { lng, lat } = frame.origin
  const [x0, y0] = mercator([lng, lat])
  // Offsets from here: whole Web Mercator places do not fit in the drawing's 32 bits.
  const vertices = standingVertices(
    {
      metre: 1,
      locate: (at, height) => {
        const [x, y] = mercator(at)
        return [x - x0, y - y0, height]
      },
    },
    false,
    standingGrounds,
    0,
  )
  const count = vertices.length / 6
  const positions = new Float32Array(count * 3)
  const colors = new Uint8Array(count * 3)
  const north = 360 * Math.cos((lat * Math.PI) / 180)
  for (let i = 0; i < count; i++) {
    const [x, y, up, ...rgb] = vertices.subarray(i * 6, i * 6 + 6)
    positions.set(frame.point({ lng: lng + x * 360, lat: lat - y * north, elevation: up }), i * 3)
    colors.set(
      rgb.map((c) => Math.round(c * 255)),
      i * 3,
    )
  }
  return { positions, colors, indices: Uint32Array.from({ length: count }, (_, i) => i) }
}
