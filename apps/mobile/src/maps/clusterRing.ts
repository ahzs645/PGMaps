import { fromByteArray } from 'base64-js'
import { encode } from 'fast-png'

/** Draw the same clockwise wedges as the toolkit donut, starting at twelve o'clock.
 * Only the small image is rasterized. The native symbol layer draws the number.
 */
export function clusterRing(counts: number[], palette: readonly string[]) {
  const total = counts.reduce((n, count) => n + count, 0)
  if (!total || counts.length !== palette.length || counts.some((n) => !Number.isSafeInteger(n) || n < 0)) return
  const size = 80
  const radius = size / 2
  const data = new Uint8Array(size * size * 4)
  let sum = 0
  const stops = counts.map((count) => (sum += count) / total)
  const colors = palette.map((hex) => Number.parseInt(hex.slice(1), 16))
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - radius,
        dy = y + 0.5 - radius
      const r = dx * dx + dy * dy
      if (r > radius * radius) continue
      if (r < (radius * 0.62) ** 2) continue
      const angle = (Math.atan2(dx, -dy) / (Math.PI * 2) + 1) % 1
      const color = colors[stops.findIndex((end) => angle < end)]
      const i = (y * size + x) * 4
      data[i] = color >> 16
      data[i + 1] = color >> 8
      data[i + 2] = color
      data[i + 3] = 255
    }
  }
  return 'data:image/png;base64,' + fromByteArray(encode({ width: size, height: size, data, channels: 4, depth: 8 }))
}
