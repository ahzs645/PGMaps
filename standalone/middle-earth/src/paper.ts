import { clamp, type View } from './model'

type Brush = OffscreenCanvasRenderingContext2D
const smooth = (t: number) => t * t * (3 - 2 * t)
const size = 512

// A repeatable grain tile with fine fibres over three scales of value noise.
// Wrapping both the lattice and the fibres avoids seams during a long pan.
function fibres() {
  const tile = new OffscreenCanvas(size, size)
  const c = tile.getContext('2d')!
  let seed = 7
  // Mulberry32 keeps the texture identical across worker restarts.
  function random() {
    seed = (seed + 0x6d2b79f5) | 0
    let x = Math.imul(seed ^ (seed >>> 15), seed | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
  function noise(step: number) {
    const n = size / step
    const grid = Float32Array.from({ length: n * n }, random)
    return (x: number, y: number) => {
      const col = Math.floor(x / step),
        row = Math.floor(y / step)
      const u = smooth(x / step - col),
        v = smooth(y / step - row)
      const sample = (j: number) => grid[j * n + col] * (1 - u) + grid[j * n + ((col + 1) % n)] * u
      return sample(row) * (1 - v) + sample((row + 1) % n) * v - 0.5
    }
  }
  const fine = noise(4),
    medium = noise(16),
    coarse = noise(64)
  const pixels = c.createImageData(size, size)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      const value = 128 + (random() - 0.5) * 46 + fine(x, y) * 40 + medium(x, y) * 34 + coarse(x, y) * 30
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = value
      pixels.data[i + 3] = 255
    }
  c.putImageData(pixels, 0, 0)
  c.lineCap = 'round'
  for (let i = 0; i < 900; i++) {
    const x = random() * size,
      y = random() * size,
      a = random() * Math.PI * 2,
      length = 3 + random() * 16
    c.strokeStyle =
      random() > 0.5
        ? 'rgba(0,0,0,' + (0.1 + 0.2 * random()) + ')'
        : 'rgba(255,255,255,' + (0.15 + 0.25 * random()) + ')'
    c.lineWidth = 0.4 + 0.7 * random()
    for (const dx of [-size, 0, size])
      for (const dy of [-size, 0, size]) {
        const px = x + dx,
          py = y + dy
        if (px < -20 || px > size + 20 || py < -20 || py > size + 20) continue
        c.beginPath()
        c.moveTo(px, py)
        c.quadraticCurveTo(
          px + (Math.cos(a + 0.5) * length) / 2,
          py + (Math.sin(a + 0.5) * length) / 2,
          px + Math.cos(a) * length,
          py + Math.sin(a) * length,
        )
        c.stroke()
      }
  }
  return tile
}

// Adjacent powers of two keep fibres at reading size, while the phase of
// each layer stays fixed in map coordinates. Cache the intermediate blends.
function grain() {
  const tile = fibres()
  const base = tile.getContext('2d')!.createPattern(tile, 'repeat')!
  const cache = new Map<number, CanvasPattern>()
  return (density: number) => {
    const level = Math.log2(density / 1.5)
    const step = Math.round((level - Math.floor(level)) * 8)
    const scale = 2 ** -Math.floor(level)
    if (!step || step === 8) return { pattern: base, scale: step ? scale / 2 : scale }
    let pattern = cache.get(step)
    if (!pattern) {
      const blend = new OffscreenCanvas(size * 2, size * 2)
      const b = blend.getContext('2d')!
      b.imageSmoothingQuality = 'medium'
      b.drawImage(tile, 0, 0, size * 2, size * 2)
      b.globalAlpha = step / 8
      b.fillStyle = base
      b.fillRect(0, 0, size * 2, size * 2)
      pattern = b.createPattern(blend, 'repeat')!
      cache.set(step, pattern)
    }
    return { pattern, scale: scale / 2 }
  }
}

export function paperLayer(image: ImageBitmap) {
  const tile = new OffscreenCanvas(image.width * 2, image.height * 2)
  const c = tile.getContext('2d')!
  for (const x of [1, -1])
    for (const y of [1, -1]) {
      c.setTransform(x, 0, 0, y, x < 0 ? tile.width : 0, y < 0 ? tile.height : 0)
      c.drawImage(image, 0, 0)
    }
  image.close()
  const reduced = new OffscreenCanvas(tile.width / 4, tile.height / 4)
  const ctx = reduced.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(tile, 0, 0, reduced.width, reduced.height)
  const sharp = c.createPattern(tile, 'repeat')!
  const soft = ctx.createPattern(reduced, 'repeat')!
  const texture = grain()
  // The survey paper starts at (110,90). Its low resolution version
  // covers the exact same area as the original at every zoom.
  sharp.setTransform(new DOMMatrix([1, 0, 0, 1, 110, 90]))
  soft.setTransform(new DOMMatrix([4, 0, 0, 4, 110, 90]))
  return (brush: Brush, { at: [x, y], width, height, scale: z }: View) => {
    const dx = (width / 2 + 1) / z,
      dy = (height / 2 + 1) / z
    function paint(pattern: CanvasPattern, alpha: number) {
      brush.globalAlpha = alpha
      brush.fillStyle = pattern
      brush.fillRect(x - dx, y - dy, dx * 2, dy * 2)
    }
    brush.save()
    brush.imageSmoothingQuality = 'medium'
    const blur = smooth(clamp((z - 2.2) / (9 - 2.2)))
    if (blur < 1) paint(sharp, 1)
    if (blur > 0) paint(soft, blur)
    const density = (z * brush.canvas.width) / width
    const { pattern, scale } = texture(density)
    pattern.setTransform(new DOMMatrix([scale, 0, 0, scale, 0, 0]))
    brush.globalCompositeOperation = 'soft-light'
    paint(pattern, 0.72 + 0.18 * smooth(clamp((density - 2) / 6)))
    brush.restore()
  }
}
