import { clamp } from '@/lib/cloudburst/model'

// Build a soft cloud from the optical thickness through overlapping ellipsoids.
// Bake the density and sunlight once. Only the puff positions, scale and opacity
// change per frame, so a phone never needs to ray march the entire sky.
function vapour(seed: number, dense: boolean) {
  const canvas = document.createElement('canvas')
  const w = (canvas.width = 256)
  const h = (canvas.height = 144)
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(w, h)
  const random = Float32Array.from({ length: 128 * 128 }, () => {
    seed = Math.imul(seed, 1664525) + 1013904223
    return (seed >>> 0) / 4294967296 - 0.5
  })
  function noise(x: number, y: number) {
    const i = Math.floor(x),
      j = Math.floor(y)
    const dx = x - i,
      dy = y - j
    const u = dx * dx * (3 - 2 * dx),
      v = dy * dy * (3 - 2 * dy)
    const a = (i & 127) + 128 * (j & 127),
      b = (i & 127) + 128 * ((j + 1) & 127)
    return (1 - v) * (random[a] * (1 - u) + random[a + 1] * u) + v * (random[b] * (1 - u) + random[b + 1] * u)
  }
  const density = new Float32Array(w * h)
  const lobes = [
    [-0.52, 0.12, 0.49, 0.31],
    [0.46, 0.09, 0.56, 0.34],
    [-0.13, -0.1, 0.54, 0.48],
    [0.28, -0.12, 0.39, 0.32],
    [-0.11, 0.18, 0.63, 0.26],
  ]
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      // Distort the silhouette as well as the lighting inside each lobe.
      const x = (i - w / 2) / 98 + noise(i * 0.15, j * 0.15) * 0.055,
        y = (j - h / 2) / 98 + noise(j * 0.09, i * 0.09) * 0.09 + noise(i * 0.29, j * 0.29) * 0.035
      let thickness = 0
      for (const [cx, cy, rx, ry] of lobes) {
        const d = 1 - ((x - cx) / rx) ** 2 - ((y - cy) / ry) ** 2
        thickness += Math.max(0, d) ** 2
      }
      let texture = 0
      for (let f = 4; f <= 128; f *= 2) texture += noise((i * f) / w, (j * f) / w) * Math.pow(4 / f, 0.77)
      density[j * w + i] =
        clamp(Math.sqrt(thickness) * (dense ? 1.95 : 0.86) + texture * 0.55) * clamp(thickness * (dense ? 42 : 14))
    }
  for (let i = 0; i < density.length; i++) {
    const a = density[i]
    if (!a) continue
    // Sunlight comes from the upper left, as it does on the terrain.
    const shade = clamp(
      (dense ? 0.14 : 0.31) +
        (Math.floor(i / w) - h / 2) / 94 +
        (density[i - w * 9 - 6] - a) * 0.6 +
        (density[i - w * 3 - 2] - a) * 0.45,
    )
    image.data[4 * i] = 255 - 116 * shade
    image.data[4 * i + 1] = 255 - 97 * shade
    image.data[4 * i + 2] = 251 - 70 * shade
    image.data[4 * i + 3] = Math.round(245 * a)
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}

export function sky() {
  const high = vapour(731, true)
  const low = vapour(345, false)
  // A bright, rising crown and slower, broader grey base billow separately.
  return (ctx: CanvasRenderingContext2D, x: number, y: number, r: number, time: number, rain: number) => {
    const t = time * 0.001
    const lift = Math.sin(t * 1.54) * r * 0.034
    const drift = Math.sin(t * 0.94) * r * 0.07
    ctx.save()
    const alpha = ctx.globalAlpha
    ctx.globalAlpha *= 0.8
    ctx.drawImage(low, x - r * 1.43 + drift, y - r * 0.43, r * 2.86, r * 1.1)
    ctx.globalAlpha = alpha * (1 - 0.47 * rain)
    ctx.drawImage(high, x - r * 1.22 - drift, y - r * 0.81 + lift, r * 2.42, r * 1.27)
    ctx.globalAlpha = alpha * (0.36 + 0.17 * rain)
    ctx.drawImage(low, x - r * 0.9 + drift, y - r * 0.65 - lift, r * 1.96, r * 0.92)
    ctx.restore()
  }
}
