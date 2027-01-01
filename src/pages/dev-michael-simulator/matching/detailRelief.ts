import { mercatorToLngLat } from '@pgmaps/geo-toolkit/terrain'
import { density, ridgeWeight, ridgeWidth, ridgeWindows } from './terrainElevation'

export const detailSize = 256
export const minzoom = 10,
  maxzoom = 14

export const slopeLight = (slope: number, ridge: number) => slope * 2.06 + ridge * 0.59

/** Same elevation tint and northwest illumination for both scales. One
 * step in the regional grid is 18 m, starting 100 m below sea level. */
export function shadePixel(pixels: Uint8ClampedArray, k: number, level: number, light: number, alpha = 255) {
  const tint = Math.max(0, Math.min(1, (level - 46) / 110))
  pixels[k] = 25 + 64 * tint + light
  pixels[k + 1] = 44 + 50 * tint + light
  pixels[k + 2] = 46 + 39 * tint + light * 0.94
  pixels[k + 3] = alpha
}

/** Render a slippy-map tile from the same USGS samples as the photo match.
 * Sample each projected height once, including a border wide enough that
 * the slope on either side of a tile seam uses its real neighbours. */
export function reliefTile(fine: Uint16Array, z: number, x: number, y: number) {
  if (z < minzoom || z > maxzoom) return null
  const side = 2 ** z
  const [west, north] = mercatorToLngLat(x / side, y / side)
  const [east, south] = mercatorToLngLat((x + 1) / side, (y + 1) / side)
  const step = 360 / (side * detailSize)
  let pixels: Uint8ClampedArray<ArrayBuffer> | null = null
  for (const { left, top, right, bottom, scale, offset } of ridgeWindows) {
    if (east <= left || west >= right || north <= bottom || south >= top) continue
    // Span at least one DEM cell in each direction. Use one scale per
    // window, correcting Mercator's vertical stretch near its centre.
    const cos = Math.cos(((top + bottom) * Math.PI) / 360)
    const dx = Math.max(1, Math.round(1 / (step * scale)))
    const dy = Math.max(1, Math.round(1 / (step * scale * cos)))
    const pad = 3 * Math.max(dx, dy)
    const stride = detailSize + 2 * pad
    const levels = new Float32Array(stride * stride)
    const lo = Math.max(-pad, Math.ceil((left - west + 0.5 / scale) / step - 0.5))
    const hi = Math.min(detailSize + pad, Math.ceil((right - west - 0.5 / scale) / step - 0.5))
    for (let row = -pad; row < detailSize + pad; row++) {
      const lat = mercatorToLngLat(0, (y + (row + 0.5) / detailSize) / side)[1]
      if (Math.min(top - lat, lat - bottom) <= 0.5 / scale) continue
      const v = (top - lat) * scale - 0.5
      const f = v - Math.floor(v)
      const line = offset + Math.floor(v) * ridgeWidth
      const target = (row + pad) * stride + pad
      for (let col = lo; col < hi; col++) {
        const u = (west + (col + 0.5) * step - left) * scale - 0.5
        const t = u - Math.floor(u)
        const i = line + Math.floor(u)
        const a = fine[i] + (fine[i + 1] - fine[i]) * t
        const b = fine[i + ridgeWidth] + (fine[i + ridgeWidth + 1] - fine[i + ridgeWidth]) * t
        levels[target + col] = (a + (b - a) * f + 1000) / 180
      }
    }
    const fx = 1 / (step * density * dx)
    const fy = 1 / (step * density * dy * cos)
    const sy = dy * stride
    const margin = 0.5 + pad * step * scale
    for (let row = 0; row < detailSize; row++) {
      const lat = mercatorToLngLat(0, (y + (row + 0.5) / detailSize) / side)[1]
      const edge = Math.min(top - lat, lat - bottom)
      if (edge <= 0) continue
      const line = (row + pad) * stride + pad
      for (let col = Math.max(0, lo); col < Math.min(detailSize, hi); col++) {
        const lng = west + (col + 0.5) * step
        const alpha = ridgeWeight(Math.min(edge, lng - left, right - lng), scale, margin) * 255
        const k = (row * detailSize + col) * 4
        // Do not overwrite the interior of an adjacent crop with a fade.
        if (!alpha || (pixels && pixels[k + 3] >= alpha)) continue
        const i = line + col
        const slope = (levels[i + dx] - levels[i - dx]) * fx + (levels[i + sy] - levels[i - sy]) * fy
        const ridge = (levels[i + 3 * dx] - levels[i - 3 * dx]) * fx + (levels[i + 3 * sy] - levels[i - 3 * sy]) * fy
        // Roll off steep local slopes gradually to leave some detail on
        // sunlit ridges and in deep shadow.
        const raw = slopeLight(slope, ridge)
        const light = raw / (1 + Math.abs(raw) / (raw < 0 ? 38 : 75))
        pixels ??= new Uint8ClampedArray(4 * detailSize * detailSize)
        shadePixel(pixels, k, levels[i], light, alpha)
      }
    }
  }
  return pixels
}
