import { fromByteArray } from 'base64-js'
import { encode } from 'fast-png'

// The number is a separate native label. Histograms with the same
// proportions and colours can share a sprite even across map visits.
const sprites = new Map<string, string>()
const size = 80
const radius = size / 2
function ringPixels() {
  const pixels: { offset: number; angle: number }[] = []
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - radius
      const dy = y + 0.5 - radius
      const r = dx * dx + dy * dy
      if (r > radius * radius || r < (radius * 0.62) ** 2) continue
      pixels.push({ offset: (y * size + x) * 4, angle: (Math.atan2(dx, -dy) / (Math.PI * 2) + 1) % 1 })
    }
  }
  return pixels.sort((a, b) => a.angle - b.angle)
}
let pixels: ReturnType<typeof ringPixels> | undefined

/** Draw the same clockwise wedges as the toolkit donut, starting at twelve o'clock.
 * Only the small image is rasterized. The native symbol layer draws the number.
 */
export function clusterRing(counts: number[], palette: readonly string[]) {
  const total = counts.reduce((n, count) => n + count, 0)
  if (!total || counts.length !== palette.length || counts.some((n) => !Number.isSafeInteger(n) || n < 0)) return
  let sum = 0
  const stops = counts.map((count) => (sum += count) / total)
  const key = palette.join(',') + '/' + stops.join(',')
  const hit = sprites.get(key)
  if (hit) return hit
  const colors = palette.map((hex) => Number.parseInt(hex.slice(1), 16))
  const data = new Uint8Array(size * size * 4)
  pixels ??= ringPixels()
  let band = 0
  for (const { offset, angle } of pixels) {
    while (angle >= stops[band]) band++
    const color = colors[band]
    data[offset] = color >> 16
    data[offset + 1] = color >> 8
    data[offset + 2] = color
    data[offset + 3] = 255
  }
  const uri =
    'data:image/png;base64,' +
    fromByteArray(encode({ width: size, height: size, data, channels: 4, depth: 8 }, { zlib: { level: 1 } }))
  if (sprites.size >= 256) sprites.delete(sprites.keys().next().value!)
  sprites.set(key, uri)
  return uri
}
