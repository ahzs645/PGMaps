/**
 * The beam drawn from the position dot towards the phone's heading: a wedge pointing up (north before the
 * symbol layer turns it), fading from the dot outwards, as a PNG the map registers as an icon. Drawn at three
 * times its size in points and shown at `HEADING_CONE_ICON_SIZE`, so it stays sharp on a 3× screen.
 *
 * Pure: no React Native or network access.
 */
import { fromByteArray } from 'base64-js'
import { encode } from 'fast-png'

/** Radius of the beam on screen, points. */
export const HEADING_CONE_RADIUS = 46
const SCALE = 3
/** `icon-size` that shows the image at `HEADING_CONE_RADIUS` points. */
export const HEADING_CONE_ICON_SIZE = 1 / SCALE
/** Opacity of the beam at the dot; it fades to nothing at its rim. */
const PEAK_ALPHA = 0.55

/**
 * RGBA pixels of a square image `2 × radius` on a side: a wedge of half-angle `halfAngle` degrees centred on
 * straight up, its edges smoothed over a pixel and its opacity falling linearly from `PEAK_ALPHA` at the centre.
 */
export function headingConePixels(radius: number, halfAngle: number, rgb: [number, number, number]): Uint8Array {
  const size = radius * 2
  const data = new Uint8Array(size * size * 4)
  const half = (Math.max(1, Math.min(179, halfAngle)) * Math.PI) / 180
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - radius
      const dy = radius - (y + 0.5)
      const r = Math.hypot(dx, dy)
      if (r >= radius) continue
      // Angle from straight up, and how far outside the wedge's edge this pixel lies, in pixels.
      const off = Math.abs(Math.atan2(dx, dy))
      const outside = r * Math.sin(Math.max(0, off - half))
      const edge = off <= half ? 1 : off - half >= Math.PI / 2 ? 0 : Math.max(0, 1 - outside)
      const rim = Math.min(1, radius - r)
      const alpha = PEAK_ALPHA * (1 - r / radius) * edge * rim
      if (alpha <= 0) continue
      const o = (y * size + x) * 4
      data[o] = rgb[0]
      data[o + 1] = rgb[1]
      data[o + 2] = rgb[2]
      data[o + 3] = Math.round(alpha * 255)
    }
  }
  return data
}

/** `#rrggbb` as three bytes; anything else is the app's blue. */
export function hexColour(hex: string): [number, number, number] {
  const match = /^#([0-9a-f]{6})$/i.exec(hex)
  const value = match ? Number.parseInt(match[1], 16) : 0x1f5fbf
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

const cones = new Map<string, string>()

/** The beam as a `data:` PNG for MapLibre's `Images`, kept per colour and opening. */
export function headingConeImage(colour: string, halfAngle: number): string {
  const key = colour + '/' + halfAngle
  const hit = cones.get(key)
  if (hit) return hit
  const radius = HEADING_CONE_RADIUS * SCALE
  const data = headingConePixels(radius, halfAngle, hexColour(colour))
  const uri =
    'data:image/png;base64,' +
    fromByteArray(
      encode({ width: radius * 2, height: radius * 2, data, channels: 4, depth: 8 }, { zlib: { level: 1 } }),
    )
  if (cones.size >= 16) cones.delete(cones.keys().next().value!)
  cones.set(key, uri)
  return uri
}
