import { clamp, type Box, type Line } from './model'
import { smooth } from './surveyText'

// The two zoom levels share every other mark. Distances are measured in
// sheet units, so zooming can add ink without sliding dots along the road.
export function roadPens(line: Line, z: number) {
  const trail = line.type === 'path'
  const weight = line.weight ?? 1
  const unit = (line.unit ?? 7) / 7
  const pitch = (trail ? 4.6 : 4.3) * unit
  const radius = (trail ? 0.6 : 0.95) * unit * weight
  const limit = line.major ? 5.6 / pitch : line.base ? 1.4 / radius : 1.8 * line.minZoom
  const scale = Math.min(1, limit / z)
  const level = -Math.log2(scale)
  const spacing = pitch / 2 ** Math.floor(level)
  const cap = (trail ? 1.12 : 1.4) * clamp(weight, 1, 1.2) * (1 - 0.15 * smooth(6, 20, z))
  return {
    spacing,
    radius: line.major ? Math.min(radius, 1.75 / z) : Math.min(radius * scale, cap / z),
    infill: smooth(0.35, 1, level - Math.floor(level)),
  }
}

// The survey rounds cumulative distance at each vertex. Match its precision
// so long stretches such as the East-West Road retain their original phase.
const lengths = new WeakMap<Line, Float32Array>()
function measure(line: Line) {
  const cached = lengths.get(line)
  if (cached) return cached
  const { pts } = line
  const arc = new Float32Array(pts.length)
  for (let i = 1; i < pts.length; i++)
    arc[i] = arc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  lengths.set(line, arc)
  return arc
}

export function dottedRoad(
  c: OffscreenCanvasRenderingContext2D,
  road: Line,
  z: number,
  [left, top, right, bottom]: Box,
  ink: string,
) {
  const { spacing, radius, infill } = roadPens(road, z)
  if (!(spacing > 0 && radius > 0)) return
  const distances = measure(road)
  const opacity = c.globalAlpha
  const variation = road.major ? 0.24 : 0.3
  c.save()
  c.fillStyle = c.strokeStyle = ink
  c.lineWidth = 2.2 / c.getTransform().a
  c.setLineDash([])
  for (let pass = 0; pass < 2; pass++) {
    if (pass && infill <= 0.01) break
    c.globalAlpha = pass ? opacity * infill : opacity
    c.beginPath()
    const offset = (pass * spacing) / 2
    for (let i = 1; i < road.pts.length; i++) {
      const [x, y] = road.pts[i - 1]
      const [u, v] = road.pts[i]
      if (Math.max(x, u) < left || Math.min(x, u) > right || Math.max(y, v) < top || Math.min(y, v) > bottom) continue
      const start = distances[i - 1]
      const end = distances[i]
      if (end <= start) continue
      const first = Math.ceil((start - offset) / spacing)
      // Polylines own the beginning of each segment and the very last end.
      for (let j = first; ; j++) {
        const at = j * spacing + offset
        if (at > end || (at === end && i < road.pts.length - 1)) break
        const k = (at - start) / (end - start)
        const a = x + (u - x) * k
        const b = y + (v - y) * k
        if (a < left || b < top || a > right || b > bottom) continue
        const texture = Math.abs(Math.sin(12.9898 * (2 * j + pass) + (road.seed ?? 0)))
        const r = radius * (1 + variation * (texture - 0.5))
        c.moveTo(a + r, b)
        c.arc(a, b, r, 0, 2 * Math.PI)
      }
    }
    c.fill()
    // The soft outer pen stays at device-pixel width in both colour schemes.
    c.globalAlpha *= 0.3
    c.stroke()
  }
  c.restore()
}
