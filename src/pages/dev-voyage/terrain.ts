import { route, track, type Frame } from './voyage'

// The illustration uses transparency for water. Keep the same pixel grid for
// both views, trimming the far sides that the chase camera never reaches.
const SCALE = 3
const WEST = 240
const SIZE = 640 * SCALE
const mapX = (frame: Frame) => (frame.x - WEST) * SCALE
const mapY = (frame: Frame) => frame.y * SCALE
const clamp = (value: number) => Math.min(1, Math.max(0, value))

export const DEPTH_COLORS = [
  '#ed4833',
  '#ff8627',
  '#ffdb43',
  '#9cde46',
  '#21d398',
  '#04c8ce',
  '#009def',
  '#1165d5',
  '#18358f',
  '#172062',
]
export const MAX_DEPTH = 22.5

// Two sweeps approximate distance to dry land, including the narrow lock walls.
function bankDistances(rgba: Uint8ClampedArray) {
  const bank = new Float32Array(SIZE * SIZE)
  for (let i = 0; i < bank.length; i++) {
    if (rgba[4 * i + 3] === 0)
      bank[i] =
        i <= SIZE
          ? 100
          : Math.min(bank[i - 1] + 1, bank[i - SIZE] + 1, bank[i - SIZE - 1] + 1.414, bank[i - SIZE + 1] + 1.414)
  }
  for (let i = bank.length - SIZE - 2; i >= 0; i--) {
    if (bank[i] > 1)
      bank[i] = Math.min(
        bank[i],
        bank[i + 1] + 1,
        bank[i + SIZE] + 1,
        bank[i + SIZE + 1] + 1.414,
        bank[i + SIZE - 1] + 1.414,
      )
  }
  return bank
}

// Interpolate each observation along the closest track segment. Across the
// river, taper to zero at the shore. This cross-section is illustrative.
function channel(bank: Float32Array) {
  const distance = new Float32Array(bank.length).fill(Infinity)
  const depth = new Float32Array(bank.length)
  const radius = 105
  const lock = track[track.length - 1]
  for (let k = 1; k < track.length; k++) {
    const a = track[k - 1],
      b = track[k]
    const ax = mapX(a),
      ay = mapY(a),
      bx = mapX(b),
      by = mapY(b)
    const dx = bx - ax,
      dy = by - ay
    const len2 = dx * dx + dy * dy
    for (let y = Math.floor(Math.min(ay, by) - radius); y < Math.max(ay, by) + radius; y++) {
      for (let x = Math.floor(Math.min(ax, bx) - radius); x < Math.max(ax, bx) + radius; x++) {
        const i = y * SIZE + x
        const t = clamp(((x - ax) * dx + (y - ay) * dy) / len2)
        const d = (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2
        if (d >= distance[i] || d > radius * radius) continue
        distance[i] = d
        depth[i] = a.depth + (b.depth - a.depth) * t
      }
    }
  }

  for (let i = 0; i < depth.length; i++) {
    const d = Math.sqrt(distance[i])
    const x = i % SIZE,
      y = Math.floor(i / SIZE)
    // Stop at the far gate instead of filling the unsampled dock beyond it.
    const beyondGate = Math.abs(y - mapY(lock)) < radius && x < mapX(lock) - 20
    if (d > radius || (!bank[i] && d > 1.5) || beyondGate) {
      depth[i] = -1
      continue
    }
    const ripple =
      Math.sin(x * 0.23 + y * 0.14) + 0.5 * Math.sin(y * 0.52 - x * 0.36) + 0.25 * Math.sin(x * 1.3 + y * 0.5)
    const lateral = d / (d + Math.max(bank[i], 2))
    const bed = depth[i] + (15 - depth[i]) * clamp(d / 25) + ripple * clamp(d / 7)
    depth[i] = Math.max(0, bed * (1 - lateral ** 2.2)) * clamp((radius - d) / 12)
  }
  return depth
}

export function buildTerrain(image: HTMLImageElement) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, -WEST * SCALE, 0)
  const rgba = ctx.getImageData(0, 0, SIZE, SIZE).data
  const depth = channel(bankDistances(rgba))
  const ramp = ctx.createLinearGradient(0, 0, 256, 0)
  DEPTH_COLORS.forEach((color, i) => ramp.addColorStop(i / (DEPTH_COLORS.length - 1), color))
  ctx.fillStyle = ramp
  ctx.fillRect(0, 0, 256, 1)
  const palette = ctx.getImageData(0, 0, 256, 1).data
  // Bake hillshade and contours once. The player only has to project the grid.
  for (let i = 0; i < depth.length; i++) {
    const z = depth[i],
      j = i * 4
    if (z < 0) {
      // Blend only the context with the themed canvas background. Modelled
      // depth colours and the scale remain opaque and identical in either theme.
      if (rgba[j + 3] === 0) {
        rgba[j] = 62
        rgba[j + 1] = 130
        rgba[j + 2] = 174
        rgba[j + 3] = 158
      } else {
        rgba[j] += 52
        rgba[j + 1] += 45
        rgba[j + 2] += 35
        rgba[j + 3] = 100
      }
    } else {
      const index = Math.round(255 * clamp(z / MAX_DEPTH)) * 4
      const slope = (depth[i - 1] - depth[i + 1]) * 0.12 + (depth[i - SIZE] - depth[i + SIZE]) * 0.1
      const shade = Math.min(1.24, Math.max(0.57, 1 + slope))
      const line = clamp(1 - Math.abs(z / 2.5 - Math.round(z / 2.5)) * 18) * 32
      for (let c = 0; c < 3; c++) rgba[j + c] = palette[index + c] * shade + line
      rgba[j + 3] = 255
    }
  }
  // Smooth the one-cell steps at the land/bed boundary before projecting.
  for (let y = 1; y < SIZE - 1; y++) {
    for (let x = 1; x < SIZE - 1; x++) {
      const i = y * SIZE + x
      if (depth[i] >= 0 && depth[i] < 5)
        depth[i] = (4 * depth[i] + depth[i - 1] + depth[i + 1] + depth[i - SIZE] + depth[i + SIZE]) / 8
    }
  }
  return { depth, colors: new Uint32Array(rgba.buffer) }
}

type Terrain = ReturnType<typeof buildTerrain>

// Interpolate both pairs of packed colour channels together. This keeps the
// shoreline smooth when it fills the view during the final lock approach.
function blend(a: number, b: number, t: number) {
  const rb = 0xff00ff
  const first = (((a & rb) * (256 - t) + (b & rb) * t) >>> 8) & rb
  const second = (((a >>> 8) & rb) * (256 - t) + ((b >>> 8) & rb) * t) & 0xff00ff00
  return first | second
}

// Project a height field in front-to-back strips. Each column only paints
// newly visible pixels, so near banks occlude the bed behind them.
export function drawTerrain(
  ctx: CanvasRenderingContext2D,
  buffer: ImageData,
  terrain: Terrain,
  frame: Frame,
  overhead: boolean,
) {
  const { width, height } = buffer
  const pixels = new Uint32Array(buffer.data.buffer)
  const { depth, colors } = terrain
  const angle = (frame.heading * Math.PI) / 180
  const rightX = Math.cos(angle),
    rightY = Math.sin(angle)
  const x = mapX(frame),
    y = mapY(frame)
  const horizon = height * 0.03
  const shipY = height * 0.67
  const zoom = 1 + 3 * clamp((frame.time - 17) / 6)
  const focal = Math.min(width * 0.78, height * 1.65)
  const behind = 100 / zoom
  const eye = ((shipY - horizon) * behind) / focal
  const scaleAt = (z: number) => (overhead ? (height * zoom) / 165 : focal / (behind + z))
  const top = new Int32Array(width).fill(height)
  pixels.fill(0)
  // Walk equally spaced rows on the water plane. Close samples are dense
  // while the distance between rows grows towards the horizon.
  const relief = 0.48 / zoom
  for (let row = height - 1; row >= (overhead ? 0 : height * 0.11); row--) {
    const scale = overhead ? scaleAt(0) : (row - horizon) / eye
    const step = 1 / scale
    const z = overhead ? (shipY - row) * step : focal * step - behind
    let sx = x + z * rightY - (width / 2) * step * rightX
    let sy = y - z * rightX - (width / 2) * step * rightY
    for (let col = 0; col < width; col++, sx += rightX * step, sy += rightY * step) {
      if (sx < 0 || sy < 0 || sx >= SIZE - 1 || sy >= SIZE - 1) continue
      const i = (sy | 0) * SIZE + (sx | 0)
      const u = sx - (sx | 0),
        v = sy - (sy | 0)
      const a = depth[i] + (depth[i + 1] - depth[i]) * u
      const b = depth[i + SIZE] + (depth[i + SIZE + 1] - depth[i + SIZE]) * u
      const to = overhead ? row : Math.max(0, Math.floor(row + (a + (b - a) * v) * scale * relief))
      if (to >= top[col]) continue
      const f = (u * 256) | 0
      const color = blend(
        blend(colors[i], colors[i + 1], f),
        blend(colors[i + SIZE], colors[i + SIZE + 1], f),
        (v * 256) | 0,
      )
      for (let j = top[col] - 1; j >= to; j--) pixels[j * width + col] = color
      top[col] = to
    }
  }
  ctx.putImageData(buffer, 0, 0)

  ctx.save()
  ctx.beginPath()
  let started = false
  for (const point of route) {
    const dx = mapX(point) - x,
      dy = mapY(point) - y
    const z = dx * rightY - dy * rightX
    if (z <= -behind * 0.85 || Math.hypot(dx, dy) > 630 / zoom) {
      started = false
      continue
    }
    const scale = scaleAt(z)
    const px = width / 2 + (dx * rightX + dy * rightY) * scale
    const py = overhead ? shipY - z * scale : horizon + eye * scale
    if (started) ctx.lineTo(px, py)
    else ctx.moveTo(px, py)
    started = true
  }
  ctx.strokeStyle = '#04264b80'
  ctx.lineWidth = 3.5
  ctx.stroke()
  ctx.lineWidth = 1.8
  ctx.strokeStyle = 'white'
  ctx.stroke()
  ctx.restore()
}
