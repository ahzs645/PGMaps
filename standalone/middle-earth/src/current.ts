import { crossingFootprint } from './crossings'
import type { Atlas, Box, View } from './model'
import { ribbon, section, waterways } from './rivers'
import { smooth } from './surveyText'

type Reach = ReturnType<typeof section>
type Brush = CanvasRenderingContext2D
const random = (index: number) => {
  const v = Math.sin(index * 127.1 + 311.7) * 43758.5453
  return v - Math.floor(v)
}

// A particle's distance is measured downstream from the source. Interpolate
// both the centreline and bank spacing so it can follow a bend at any zoom.
function point(s: Reach, at: number, lane: number) {
  let a = s.start,
    b = s.end
  while (b - a > 1) {
    const mid = (a + b) >> 1
    if (s.station[mid] < at) a = mid
    else b = mid
  }
  const t = (at - s.station[a]) / (s.station[b] - s.station[a] || 1)
  const [x, y] = s.line.pts[a],
    [r, d] = s.line.pts[b]
  const dx = r - x,
    dy = d - y
  const i = a - s.start
  const width = s.inside[i] * (1 - t) + s.inside[i + 1] * t
  const offset = (width * lane) / (2 * (Math.hypot(dx, dy) || 1))
  return { x: x + dx * t - dy * offset, y: y + dy * t + dx * offset, width }
}

function lanes(width: number) {
  if (width <= 8) return [-0.3, 0.32]
  const count = Math.max(3, Math.min(12, Math.round(3 + (width - 24) / 14)))
  if (count === 3) return [-0.5, 0.02, 0.52]
  return Array.from(
    { length: count },
    (_, i) => 1.44 * (i / (count - 1) - 0.5) + 0.08 * (random(13.7 * i + count) - 0.5),
  )
}

function prepare(s: Reach, z: number) {
  const width = s.inside[s.inside.length >> 1] * z
  const alpha = 0.85 * 0.55 * s.opacity * smooth(0.5, 1, s.open) * smooth(3, 4.5, width)
  if (alpha < 0.003) return
  const streams = lanes(width)
  const speed = 16.25 * Math.max(0.7, 1.2 - width * 0.025)
  const scale = Math.log2(z / 36)
  const tier = Math.floor(scale)
  const mix = smooth(0.5, 1, scale - tier)
  const clip = ribbon(s, s.inside)
  const begin = s.station[s.start],
    end = s.station[s.end]
  // Padded chunks keep panning cheap, but a nearby off-screen channel
  // must not keep a stationary map's animation loop alive.
  const points = s.line.pts
  let viewport: Box | undefined,
    visible = false
  return (c: Brush, seconds: number, bounds: Box) => {
    if (!viewport || bounds.some((v, i) => viewport![i] !== v)) {
      viewport = bounds
      visible = false
      const [l, t, r, b] = bounds
      for (let i = s.start; i <= s.end; i++) {
        const w = s.inside[i - s.start]
        if (w * z < 3) continue
        const [x, y] = points[i]
        if (x + w >= l && x - w <= r && y + w >= t && y - w <= b) {
          visible = true
          break
        }
      }
    }
    if (!visible) return false
    c.save()
    for (const lake of s.lakes) c.clip(lake, 'evenodd')
    c.clip(clip)
    // Blend between two particle densities without re-seeding the streaks.
    for (let level = tier; level <= tier + 1; level++) {
      const opacity = alpha * (level === tier ? 1 - mix : mix)
      if (opacity < 0.003) continue
      const density = 36 * 2 ** level
      const strokes = Array.from({ length: 6 }, () => new Path2D())
      for (const [index, lane] of streams.entries()) {
        const gap = ((40 / 1.05) * (1 + (index % 3) * 0.175)) / density
        const phase = ((speed * (1 - 0.5 * lane ** 2)) / density) * seconds + (index * 0.41 + 0.05) * gap
        const first = Math.ceil((begin - phase) / gap)
        for (let i = first; i * gap + phase <= end; i++) {
          const at = i * gap + phase
          let p = point(s, at, lane)
          if (p.width * z < 3) continue
          const length = (0.7 * (10 + 9 * random(i + index * 1000 + level * 7919))) / density
          for (let k = 0; k < strokes.length; k++) {
            const dist = at - ((k + 1) * length) / strokes.length
            if (dist < begin) break
            strokes[k].moveTo(p.x, p.y)
            p = point(s, dist, lane)
            strokes[k].lineTo(p.x, p.y)
          }
        }
      }
      for (const [i, path] of strokes.entries()) {
        const weight = 1 - i / strokes.length
        c.globalAlpha = opacity * weight
        c.lineWidth = (0.7 * (0.45 + weight * 0.4)) / z
        c.stroke(path)
      }
    }
    c.restore()
    return true
  }
}

export function riverCurrent(features: Atlas['features']) {
  const visible = waterways(features)
  const crossings = features.filter((f) => f.kind === 'place').filter((p) => p.crossing)
  let last: View | undefined
  let draws: NonNullable<ReturnType<typeof prepare>>[] = []
  let exclusions: Path2D[] = []
  return (c: Brush, v: View, ms: number, ink: string) => {
    const {
      at: [x, y],
      scale: z,
      width,
      height,
    } = v
    if (z <= 4.5) return false
    // Retain the masks during short pans. Only the particles change while
    // the map is stationary. No worker repaint is needed for water motion.
    if (
      !last ||
      last.scale !== z ||
      last.width !== width ||
      last.height !== height ||
      Math.abs(x - last.at[0]) * z > 80 ||
      Math.abs(y - last.at[1]) * z > 80
    ) {
      last = v
      const dx = (width / 2 + 125) / z,
        dy = (height / 2 + 125) / z
      const bounds: Box = [x - dx, y - dy, x + dx, y + dy]
      draws = []
      exclusions = []
      for (const reach of visible(z, bounds)) {
        if (reach.open <= 0.5 || reach.line.channel?.drowned) continue
        const draw = prepare(section(reach, z), z)
        if (draw) draws.push(draw)
      }
      if (draws.length)
        for (const p of crossings) {
          const crossing = crossingFootprint(p, z)
          if (!crossing || !crossing.alpha) continue
          const {
            at: [u, w],
            width,
            span,
            angle,
          } = crossing
          if (Math.abs(u - x) > dx + width || Math.abs(w - y) > dy + width) continue
          const mask = new Path2D()
          mask.rect(-5000, -5000, 12000, 12000)
          const box = new Path2D()
          box.rect(-span / 2, -width / 2, span, width)
          mask.addPath(box, new DOMMatrix().translate(u, w).rotate((angle * 180) / Math.PI))
          exclusions.push(mask)
        }
    }
    if (!draws.length) return false
    c.save()
    c.translate(width / 2 - z * x, height / 2 - z * y)
    c.scale(z, z)
    c.strokeStyle = ink
    c.lineCap = 'round'
    for (const path of exclusions) c.clip(path, 'evenodd')
    const dx = width / (2 * z),
      dy = height / (2 * z)
    const bounds: Box = [x - dx, y - dy, x + dx, y + dy]
    let active = false
    for (const draw of draws) if (draw(c, ms / 1000, bounds)) active = true
    c.restore()
    return active
  }
}
