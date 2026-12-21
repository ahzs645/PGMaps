import { type Area, type Box, type Label, type Line, type Place, type Point } from './model'
import { nameOpacity, smooth, zoomOpacity } from './surveyText'

type Brush = OffscreenCanvasRenderingContext2D

// The survey evaluates water coverage per line, including the lines of an
// island or settlement name. Curved text is laid out at 32 steps per octave.
export function contourGaps(name: Label | Place, z: number): Box[] {
  if (!name.clearance || !name.cap || !name.capLimit || nameOpacity(name, z) < 0.03) return []
  const k = Math.min(1, name.capLimit / (z * name.cap))
  const level = -Math.round(32 * Math.log2(k))
  const boxes: Box[] = []
  for (const window of name.clearance) {
    if ('step' in window) {
      if (window.step === level) boxes.push(window.box)
    } else {
      const {
        range: [low, high],
        box: [x, y, r, b],
        anchor: [u, v],
      } = window
      if (k >= low && (k < high || high === 1))
        boxes.push([u + (x - u) * k, v + (y - v) * k, u + (r - u) * k, v + (b - v) * k])
    }
  }
  return boxes
}

export function nearshore(z: number) {
  const step = 9 / z
  return [0.84, 0.6, 0.54].flatMap((opacity, i) => {
    const gap = step * (i + 1)
    const alpha = opacity * smooth(0.35 * step, 0.75 * step, 5.1 - gap)
    return alpha > 0.01 ? [{ gap, alpha }] : []
  })
}

function polygon(path: Path2D, points: Point[]) {
  path.moveTo(...points[0])
  for (let i = 1; i < points.length; i++) path.lineTo(...points[i])
  path.closePath()
}

// Split long banks once, retaining a shared endpoint and the full sequence
// for tangent and bend checks on either side of the chunk boundary.
function sections(points: Point[], lake?: Area) {
  const normals = points.map((_, i): Point => {
    const [x, y] = points[Math.max(0, i - 1)]
    const [r, b] = points[Math.min(points.length - 1, i + 1)]
    const length = Math.hypot(r - x, b - y) || 1
    return [(y - b) / length, (r - x) / length]
  })
  const parts = []
  for (let start = 0; start < points.length - 1; start += 128) {
    const end = Math.min(points.length - 1, start + 128)
    const piece = points.slice(start, end + 1)
    const xs = piece.map((p) => p[0]),
      ys = piece.map((p) => p[1])
    const box: Box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    parts.push({ points, normals, box, start, end, lake })
  }
  return parts
}

function parallel(c: Brush, part: ReturnType<typeof sections>[number], gap: number) {
  const { points, normals, start, end } = part
  const spacing = Math.hypot(points[start][0] - points[start + 1][0], points[start][1] - points[start + 1][1])
  const radius = Math.max(3, Math.ceil((3 * gap) / Math.max(0.001, spacing)))
  const limit = (0.8 * gap) ** 2
  for (const side of [gap, -gap]) {
    let drawing = false
    for (let i = start; i <= end; i++) {
      const x = points[i][0] + side * normals[i][0],
        y = points[i][1] + side * normals[i][1]
      // Reject the loop where an offset doubles back through a narrow inlet.
      let clear = true
      for (let j = Math.max(0, i - radius); j <= Math.min(points.length - 1, i + radius); j++) {
        const p = points[j]
        if ((p[0] - x) ** 2 + (p[1] - y) ** 2 < limit) {
          clear = false
          break
        }
      }
      if (clear) {
        if (drawing) c.lineTo(x, y)
        else c.moveTo(x, y)
      }
      drawing = clear
    }
  }
}

export function shoreline(features: (Line | Area)[]) {
  const coasts = features
    .filter((f): f is Line => f.kind === 'line' && f.type === 'coast' && !f.hidden)
    .map((f) => f.pts)
  const lakes = features.filter((f): f is Area => f.kind === 'area' && f.type === 'water' && !f.hidden)
  const edges = coasts.flatMap((p) => sections(p))
  for (const lake of lakes) edges.push(...sections([...lake.poly, lake.poly[0]], lake))

  // Stitch the open north-to-south mainland coast and close it westward.
  // The remaining loops enclose islands or headlands above the survey.
  const water = new Path2D()
  const mainland = coasts.find((p) => p[0][1] < -60 && p.at(-1)![1] > -60)
  if (!mainland) throw Error('Missing mainland coast')
  const rest = new Set(coasts)
  rest.delete(mainland)
  const path = mainland.slice()
  while (path.at(-1)![1] < 1310) {
    const [x, y] = path.at(-1)!
    const next = [...rest].find((p) => Math.hypot(p[0][0] - x, p[0][1] - y) < 3)
    if (!next) throw Error('Disconnected mainland coast')
    rest.delete(next)
    for (const point of next) path.push(point)
  }
  path.push([-10000, path.at(-1)![1]], [-10000, path[0][1]])
  polygon(water, path)
  for (const island of rest) polygon(water, island)
  for (const lake of lakes) polygon(water, lake.poly)
  return {
    water,
    draw(c: Brush, z: number, [left, top, right, bottom]: Box, strength: number) {
      const bands = nearshore(z)
      if (!bands.length) return
      const visible = edges.filter(
        ({ box: [x, y, r, b], lake }) =>
          x < right + 6 && y < bottom + 6 && r > left - 6 && b > top - 6 && (!lake || zoomOpacity(lake, z) > 0),
      )
      if (!visible.length) return
      c.save()
      c.clip(water, 'evenodd')
      c.lineCap = 'butt'
      c.lineWidth = 1.15 / z
      for (const { gap, alpha } of bands) {
        c.globalAlpha = strength * alpha
        c.beginPath()
        for (const edge of visible) parallel(c, edge, gap)
        c.stroke()
      }
      c.restore()
    },
  }
}
