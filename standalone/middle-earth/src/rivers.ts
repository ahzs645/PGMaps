import { clamp, type Atlas, type Box, type Line } from './model'
import { smooth, zoomOpacity } from './surveyText'

export type Channel = {
  profile: number[]
  forkStart?: boolean
  forkEnd?: boolean
  lakes?: string[]
  drowned?: boolean
  bulge?: number[]
  islands?: { fraction: number; side: number; width: number; length: number }[]
}

type Brush = OffscreenCanvasRenderingContext2D

// Pen sizes are in CSS pixels. In the overview the cap depends on the
// river's weight. Close up it is a pair of fine banks with an open centre.
function pen(stream: boolean, weight: number) {
  if (stream || weight <= 1) return Math.max(0.45, weight * (stream ? 1.6 : 2.05))
  if (weight < 1.3) return 2.05 + (weight - 1) * (0.25 / 0.3)
  if (weight < 1.6) return 2.3 + (weight - 1.3) * (0.4 / 0.3)
  if (weight < 2) return 2.7 + (weight - 1.6) * (0.15 / 0.4)
  return Math.min(2.95, 2.85 + 0.05 * (weight - 2))
}

function opening(cap: number) {
  return clamp(6 * (2.05 / cap) ** 3.86, 4.5, 30)
}

function growth(zoom: number, broad = false) {
  if (zoom <= 1) return 1
  return (zoom ** (broad ? -3 : -1.8) + (broad ? 4.2 : 2.4) ** -4) ** -0.25
}

// Weights include catchment size, upstream tributaries and pen variation.
// Widths are returned in sheet coordinates for both canvases.
export function riverWidth(line: Line, index: number, z: number) {
  const stream = line.type === 'stream'
  const nominal = line.weight ?? 1
  const channel = line.channel
  const w = channel ? channel.profile[index] / 10000 : nominal
  const max = pen(stream, w)
  const hair = (stream ? 1.6 : 1.95) * ((line.unit ?? 7) / 7) * w
  if (z <= 4.5 || channel?.drowned) return { total: Math.min(hair, max / z), inner: 0 }
  const start = opening(pen(stream, Math.min(nominal, w)))
  if (z <= start) return { total: Math.min(hair, max / z), inner: 0 }
  const open = smooth(start, 1.8 * start, z)
  const width = Math.min(hair, (max + ((stream ? 2.1 : 2.6) - max) * open) / z)
  const swell = ((channel?.bulge?.[index] ?? 0) / 10000) * open
  let total = width * growth(z / start) * (1 + 0.6 * open) * (1 + (w - 1) * 0.8 * open) * (1 + swell)
  if (!stream && nominal >= 2 && w > 1.6)
    total *= 1 + smooth(1.6, 2, w) * open * (growth(z / 6, true) / growth(z / 6) - 1)
  return { total, inner: Math.max(0, total - width * (1 - open) - (2.2 * open) / z) }
}

type Span = {
  line: Line
  station: Float64Array
  start: number
  end: number
  opacity: number
  open: number
  lakes: Path2D[]
}

// Cull before building either bank. Station zero never changes during a
// pan, even when a winding stream crosses the screen several times.
export function waterways(features: Atlas['features']) {
  const water = new Map<string, { path: Path2D; from: number }>()
  for (const lake of features) {
    if (lake.kind !== 'area' || lake.type !== 'water' || lake.hidden) continue
    const path = new Path2D()
    path.rect(-5000, -5000, 12000, 12000)
    lake.poly.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)))
    path.closePath()
    water.set(lake.id, { path, from: lake.minZoom })
  }
  const rivers = features
    .filter((f): f is Line => f.kind === 'line' && !f.hidden && (f.type === 'river' || f.type === 'stream'))
    .map((line) => {
      const { pts, channel } = line
      const station = new Float64Array(pts.length)
      const chunks = []
      for (let i = 1; i < pts.length; i++) {
        const [x, y] = pts[i]
        const [u, v] = pts[i - 1]
        station[i] = station[i - 1] + Math.hypot(x - u, y - v)
      }
      for (let start = 0; start < pts.length - 1; start += 40) {
        const end = Math.min(pts.length - 1, start + 40)
        const xs = [],
          ys = []
        for (let i = start; i <= end; i++) {
          xs.push(pts[i][0])
          ys.push(pts[i][1])
        }
        chunks.push({
          start,
          end,
          left: Math.min(...xs),
          right: Math.max(...xs),
          top: Math.min(...ys),
          bottom: Math.max(...ys),
        })
      }
      const from = opening(pen(line.type === 'stream', line.weight ?? 1))
      const lakes = (channel?.drowned ? [] : (channel?.lakes ?? [])).flatMap((id) => water.get(id) ?? [])
      return { line, station, chunks, from, lakes }
    })

  return (z: number, [x, y, r, b]: Box) => {
    const visible: Span[] = []
    for (const { line, station, chunks, from, lakes } of rivers) {
      const open = smooth(from, 1.8 * from, z)
      const opacity = zoomOpacity(line, z) * (line.channel?.drowned ? 1 - open : 1)
      if (opacity < 0.003) continue
      let last: Span | undefined
      for (const { start, end, left, right, top, bottom } of chunks) {
        if (x > right || r < left || y > bottom || b < top) continue
        if (last && last.end === start) last.end = end
        else {
          last = {
            line,
            station,
            start,
            end,
            opacity,
            open,
            lakes: lakes.filter((l) => l.from <= z).map((l) => l.path),
          }
          visible.push(last)
        }
      }
    }
    return visible
  }
}

type Section = Span & {
  stride: number
  widths: Float32Array
  inside: Float32Array
  left: Float32Array
  down: Float32Array
  turn: Float32Array
}

// A sharp bend can fold the inside bank back across its own channel.
// Its local circumradius is the largest safe offset. The sign identifies
// the inside of the turn, and zero denotes an unrestricted straight reach.
function bendLimit(line: Line, i: number, width: number) {
  const step = Math.max(1, Math.round(width * 3))
  const [x, y] = line.pts[Math.max(0, i - step)]
  const [a, b] = line.pts[i]
  const [r, d] = line.pts[Math.min(line.pts.length - 1, i + step)]
  const cross = (a - x) * (d - b) - (b - y) * (r - a)
  if (Math.abs(cross) < 1e-9) return 0
  const first = (a - x) ** 2 + (b - y) ** 2
  const second = (r - a) ** 2 + (d - b) ** 2
  const chord = (r - x) ** 2 + (d - y) ** 2
  return (0.475 * Math.sqrt(first * second * chord)) / cross
}

export function section(span: Span, z: number): Section {
  const { line, start, end } = span
  // The survey has six vertices per map unit. At overview scale keep
  // roughly one vertex per pixel. Powers of two divide every 40-point
  // chunk, so panning cannot change the samples. Open banks use them all.
  const stride = span.open ? 1 : 2 ** clamp(Math.floor(Math.log2(6 / z)), 0, 3)
  const count = 1 + Math.ceil((end - start) / stride)
  const widths = new Float32Array(count),
    inside = new Float32Array(count)
  const left = new Float32Array(count),
    down = new Float32Array(count),
    turn = new Float32Array(count)
  for (let j = 0; j < count; j++) {
    const i = Math.min(end, start + j * stride)
    const { total, inner } = riverWidth(line, i, z)
    widths[j] = total
    inside[j] = inner
    if (span.open) turn[j] = bendLimit(line, i, total)
    const [x, y] = line.pts[Math.max(0, i - stride)]
    const [u, v] = line.pts[Math.min(line.pts.length - 1, i + stride)]
    const length = Math.hypot(u - x, v - y) || 1
    left[j] = (y - v) / length
    down[j] = (u - x) / length
  }
  return { ...span, stride, widths, inside, left, down, turn }
}

// Walk down one bank and back up the other. Round only true endpoints.
// Shared mouths are flat at a split so the branch walls cannot poke out.
export function ribbon(s: Section, widths: Float32Array, feather = 0) {
  const path = new Path2D()
  const { line, start, end, left, down, stride } = s
  for (const side of [-1, 1]) {
    const first = side < 0 ? 0 : widths.length - 1
    const last = side < 0 ? widths.length - 1 : 0
    for (let j = first; j !== last - side; j -= side) {
      const i = Math.min(end, start + j * stride)
      const [x, y] = line.pts[i]
      const limit = s.turn[j] * side
      const offset = widths[j] / 2 + feather
      const radius = side * (limit > 0 ? Math.min(limit, offset) : offset)
      path.lineTo(x + left[j] * radius, y + down[j] * radius)
    }
    const cap =
      side < 0 ? end === line.pts.length - 1 && !line.channel?.forkEnd : start === 0 && !line.channel?.forkStart
    if (cap && widths[last] > 0) {
      const angle = Math.atan2(side * down[last], side * left[last])
      path.arc(...line.pts[side < 0 ? end : start], widths[last] / 2 + feather, angle, angle + Math.PI)
    }
  }
  path.closePath()
  return path
}

// The broadest rivers have three fine, broken lines printed in the bed.
// These remain visible with animation disabled.
function drawRipples(c: Brush, s: Section, z: number) {
  const { line, start, end, station, left, down, inside } = s
  const width = riverWidth(line, (line.pts.length - 1) >> 1, z).inner * z
  if (width <= 12) return
  c.save()
  for (const lake of s.lakes) c.clip(lake, 'evenodd')
  c.clip(ribbon(s, inside))
  c.globalAlpha = 0.32 * s.opacity * smooth(12, 24, width)
  c.lineWidth = 0.6 / z
  c.lineCap = 'round'
  for (const [k, lane] of [0, 0.26, -0.3].entries()) {
    const dash = (6 + 3 * k) / z
    c.setLineDash([dash, 1.7 * dash])
    c.lineDashOffset = -station[start] - (2.3 * k) / z
    c.beginPath()
    for (let i = start; i <= end; i++) {
      const j = i - start,
        offset = inside[j] * lane
      const [x, y] = line.pts[i]
      c.lineTo(x + left[j] * offset, y + down[j] * offset)
    }
    c.stroke()
  }
  c.restore()
}

function drawIslands(c: Brush, s: Section, z: number) {
  const { channel, pts } = s.line
  const { station, start, end } = s
  for (const island of channel?.islands ?? []) {
    const dist = station[station.length - 1] * island.fraction
    if (dist < station[start] || dist > station[end]) continue
    let i = Math.max(1, start)
    while (station[i] < dist) i++
    const j = i - start
    const width = s.inside[j]
    const alpha = smooth(4, 9, width * z) * s.opacity * s.open
    if (!alpha) continue
    const t = (dist - station[i - 1]) / (station[i] - station[i - 1] || 1)
    const [x, y] = pts[i - 1]
    const dx = pts[i][0] - x,
      dy = pts[i][1] - y
    const offset = (island.side * width) / (Math.hypot(dx, dy) || 1)
    c.save()
    c.globalAlpha = alpha
    c.translate(x + dx * t - dy * offset, y + dy * t + dx * offset)
    c.rotate(Math.atan2(dy, dx))
    c.beginPath()
    const length = island.length * 0.425,
      radius = width * 0.19 * island.width
    c.moveTo(-length, 0)
    c.bezierCurveTo(-length, radius * 1.55, length, radius * 1.12, length, 0)
    c.bezierCurveTo(length, -radius * 1.12, -length, -radius * 1.55, -length, 0)
    c.closePath()
    c.lineWidth = 0.99 / z
    c.stroke()
    c.restore()
  }
}

export function riverBanks(features: Atlas['features']) {
  const visible = waterways(features)
  return (c: Brush, z: number, crop: Box, ink: string, strength: number) => {
    const reaches = visible(z, crop)
    if (!reaches.length) return
    c.save()
    c.globalCompositeOperation = 'source-over'
    c.strokeStyle = c.fillStyle = ink
    const feather = 1.1 / c.getTransform().a
    const open: Section[] = []
    for (const reach of reaches) {
      const s = section(reach, z)
      c.save()
      for (const lake of s.lakes) c.clip(lake, 'evenodd')
      c.globalAlpha = 0.3 * strength * s.opacity
      c.fill(ribbon(s, s.widths, feather))
      c.globalAlpha = strength * s.opacity
      c.fill(ribbon(s, s.widths))
      if (s.open && s.inside.some((w) => w > 0)) open.push(s)
      c.restore()
    }
    // Hollow all channels after *every* outer bank has been painted. Thus
    // each tributary clears its own mouth through the receiving river, in
    // either feature order. The paper below this transparent layer survives.
    c.globalCompositeOperation = 'destination-out'
    c.globalAlpha = 1
    for (const s of open) c.fill(ribbon(s, s.inside))
    c.globalCompositeOperation = 'source-over'
    for (const s of open) {
      drawRipples(c, s, z)
      drawIslands(c, s, z)
    }
    c.restore()
  }
}
