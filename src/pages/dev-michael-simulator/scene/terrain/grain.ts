import * as T from 'three'
import { seededRandom } from '@/lib/seededRandom'
import { clamp, mix } from '../../core/route'

const side = 512
let tile: Uint8Array | undefined

/**
 * Four repeating detail maps in one lookup. Build the pixels once for the
 * whole trip. Mipmaps make the small stones and tread disappear into the
 * distance without shimmering on a moving camera.
 */
function makeTile() {
  const rng = seededRandom(51384)
  const pixels = new Uint8ClampedArray(side * side * 4)
  const grid = new Float32Array(256 * 256).map(() => rng())
  const corner = (x: number, y: number, n: number) => grid[(x & (n - 1)) + 256 * (y & (n - 1))]
  const noise = (x: number, y: number, n: number) => {
    const a = (x * n) / side,
      b = (y * n) / side
    const i = Math.floor(a),
      j = Math.floor(b)
    return mix(
      mix(corner(i, j, n), corner(i + 1, j, n), a - i),
      mix(corner(i, j + 1, n), corner(i + 1, j + 1, n), a - i),
      b - j,
    )
  }
  // The crust breaks between neighbouring cells. Disturb the edges slightly
  // with the same fine grain that shows up in the middle of each plate.
  const cells = 19
  const seeds = new Float32Array(cells * cells * 2).map(() => 0.08 + 0.84 * rng())
  function crust(x: number, y: number) {
    const a = (x * cells) / side,
      b = (y * cells) / side
    let first = 10,
      second = 10
    for (let j = Math.floor(b) - 1; j <= Math.floor(b) + 1; j++) {
      for (let i = Math.floor(a) - 1; i <= Math.floor(a) + 1; i++) {
        const k = 2 * (((i + cells) % cells) + cells * ((j + cells) % cells))
        const dx = i + seeds[k] - a,
          dy = j + seeds[k + 1] - b
        const d = dx * dx + dy * dy
        if (d < first) {
          second = first
          first = d
        } else if (d < second) second = d
      }
    }
    const gap = Math.sqrt(second) - Math.sqrt(first)
    return 128 - 111 * clamp(1 - gap * 17) + 35 * clamp(1 - Math.abs(gap - 0.086) * 13)
  }
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const p = 4 * (x + y * side)
      const fines = noise(x, y, 256) - 0.5
      const clod = noise(x, y, 64) - 0.5
      const dust = noise(x, y, 16) - 0.5
      pixels[p] = 128 + 118 * (noise(x, y, 8) - 0.5) + 69 * dust + 34 * clod + 25 * fines
      pixels[p + 1] = 128 + (rng() - 0.5) * 76 + fines * 44 + clod * 32
      pixels[p + 2] = crust(x + fines * 2 + clod * 5 + dust * 7, y + clod * 2 - dust * 6)
      // Impressions of the two offset rows of lugs on either side of the
      // tyre. The road shader samples this channel in road coordinates.
      const u = x / side - 0.5
      const lug = ((y * 32) / side + Math.abs(u) * 0.91 + (u < 0 ? 0.45 : 0)) % 1
      const lip = clamp(1 - Math.abs(lug - 0.18) * 8)
      const mark = clamp(1.33 - Math.abs(lug - 0.48) * 5)
      pixels[p + 3] = (152 - 73 * mark + 34 * lip) * (Math.abs(u) < 0.07 ? 0.84 : 1)
    }
  // Small broken stones. Stamp a dark edge and a sun-facing facet on a
  // turned ellipse. More rock in some patches, exposed fines in others.
  for (let j = 0; j < 6200; j++) {
    const x = rng() * side,
      y = rng() * side
    const radius = 0.78 + rng() ** 2 * 4.2 * (0.55 + noise(x, y, 16))
    const yaw = rng() * Math.PI,
      a = Math.cos(yaw),
      b = Math.sin(yaw)
    const thin = 1 + rng() * 0.96
    const shade = 75 + rng() * 99
    for (let v = Math.floor(y - radius); v <= y + radius; v++)
      for (let u = Math.floor(x - radius); u <= x + radius; u++) {
        const dx = (u - x) / radius,
          dy = (v - y) / radius
        const m = dx * a + dy * b,
          n = (dy * a - dx * b) * thin
        const d = m * m + n * n
        if (d > 1) continue
        const p = 4 * ((u & (side - 1)) + side * (v & (side - 1))) + 1
        const stone = d > 0.68 ? 59 : shade + (dx + 0.64 * dy < -0.17 ? 58 : -9)
        pixels[p] = mix(pixels[p], stone, clamp((1 - d) * 4))
      }
  }
  return new Uint8Array(pixels.buffer)
}

export function groundDetail() {
  tile ??= makeTile()
  const t = new T.DataTexture(tile, side, side)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.generateMipmaps = true
  t.minFilter = T.LinearMipmapLinearFilter
  t.magFilter = T.LinearFilter
  t.needsUpdate = true
  return t
}
