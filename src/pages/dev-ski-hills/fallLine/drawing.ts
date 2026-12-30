import { rise } from '../skiHill'
import { WINTER } from '../winterStyle'
import type { Part, RunAnalysis } from './analysis'
import type { Trace } from './flow'
import { INK, LEFT, RIGHT, tiltColour, type Place, type RibbonRow } from './ribbon'

type Pixel = { x: number; y: number }
export type Project = (p: Place) => Pixel
export interface ViewData {
  runs: RunAnalysis[]
  part: Part
  ribbon: RibbonRow[]
  whole: boolean
}

type Stroke = { points: Pixel[]; part: Part; run: RunAnalysis }
export function nearest(lines: Stroke[], x: number, y: number) {
  let distance = 14
  let hit: { id: string; way: number; index: number; title: string } | null = null
  for (const { points, part, run } of lines) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i]
      if (
        x < Math.min(a.x, b.x) - distance ||
        x > Math.max(a.x, b.x) + distance ||
        y < Math.min(a.y, b.y) - distance ||
        y > Math.max(a.y, b.y) + distance
      )
        continue
      const dx = b.x - a.x,
        dy = b.y - a.y
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)))
      const d = Math.hypot(x - a.x - t * dx, y - a.y - t * dy)
      if (d >= distance) continue
      distance = d
      hit = { id: run.item.id, way: part.way, index: i - 1 + t, title: run.item.title }
    }
  }
  return hit
}

function stroke(ctx: CanvasRenderingContext2D, colour: string, width: number) {
  ctx.strokeStyle = colour
  ctx.lineWidth = width
  ctx.stroke()
}

function path(ctx: CanvasRenderingContext2D, points: Pixel[]) {
  ctx.beginPath()
  for (const p of points) ctx.lineTo(p.x, p.y)
}

function dot(ctx: CanvasRenderingContext2D, p: Pixel, radius: number, fill: string) {
  ctx.beginPath()
  ctx.arc(p.x, p.y, radius, 0, 2 * Math.PI)
  ctx.fillStyle = fill
  ctx.fill()
  stroke(ctx, '#ffffff', 1.5)
}

function label(ctx: CanvasRenderingContext2D, p: Pixel, inward: Pixel, text: string, w: number, h: number) {
  if (p.x < 0 || p.y < 0 || p.x > w || p.y > h) return
  dot(ctx, p, 4.5, INK)
  // Following the run reverses the overview. Put the label on the side away
  // from the next stretch of trail, leaving room for the moving cross section.
  const y = Math.min(h - 17, Math.max(17, p.y + (inward.y >= p.y ? -24 : 24)))
  if (Math.abs(y - p.y) < 19) return
  ctx.font = '600 12px system-ui, sans-serif'
  ctx.textBaseline = 'middle'
  const width = ctx.measureText(text).width + 18
  const right = y < 232 ? 65 : 6
  const left = y < 64 ? 137 : 6
  const x = Math.max(left, Math.min(w - width - right, p.x - width / 2))
  ctx.beginPath()
  ctx.roundRect(x, y - 12, width, 24, 7)
  ctx.fillStyle = INK
  ctx.fill()
  stroke(ctx, 'rgba(255,255,255,0.8)', 1)
  ctx.fillStyle = '#fff'
  ctx.fillText(text, x + 9, y + 0.5)
}

function widen(p: Pixel, edge: Pixel) {
  const dx = edge.x - p.x,
    dy = edge.y - p.y
  const scale = Math.max(1, 5 / (Math.hypot(dx, dy) || 1))
  return { x: p.x + dx * scale, y: p.y + dy * scale }
}

/** Each row is drawn across the skier, so the colours rotate with the terrain. */
function band(ctx: CanvasRenderingContext2D, rows: RibbonRow[], project: Project) {
  const raw = rows.map(({ left, sample, right }) => {
    const middle = project(sample)
    return { left: widen(middle, project(left)), middle, right: widen(middle, project(right)) }
  })
  // A sharp bend can make adjacent cross sections cross. Soften the projected outline
  // independently of the measured centre, which must still match the chart and selection.
  const points = raw.map(({ middle }, i) => {
    const edge = (side: 'left' | 'right') => {
      if (!i || i === raw.length - 1) return raw[i][side]
      const a = raw[i - 1][side],
        b = raw[i][side],
        c = raw[i + 1][side]
      return { x: (a.x + 2 * b.x + c.x) / 4, y: (a.y + 2 * b.y + c.y) / 4 }
    }
    return { middle, left: edge('left'), right: edge('right') }
  })
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i]
    // In an oblique view the cross section need not be perpendicular to the projected
    // centre line. Keep the colour steady along each short segment to avoid saw teeth.
    const dx = b.middle.x - a.middle.x,
      dy = b.middle.y - a.middle.y
    const vx = a.right.x - a.left.x,
      vy = a.right.y - a.left.y
    const along = (dx * vx + dy * vy) / (dx * dx + dy * dy || 1)
    const gradient = ctx.createLinearGradient(a.left.x, a.left.y, a.right.x - along * dx, a.right.y - along * dy)
    const { cuts, sample } = rows[i - 1]
    const width = sample.left + sample.right
    cuts.forEach((cut, j) =>
      gradient.addColorStop(width ? Math.max(0, Math.min(1, (sample.left + cut.across) / width)) : j / 10, cut.colour),
    )
    path(ctx, [a.left, b.left, b.right, a.right])
    ctx.closePath()
    ctx.fillStyle = gradient
    ctx.fill()
    ctx.lineWidth = 1.25
    ctx.strokeStyle = gradient
    ctx.stroke()
  }
  for (const side of ['left', 'right'] as const) {
    path(
      ctx,
      points.map((p) => p[side]),
    )
    stroke(ctx, '#fff', 3)
    ctx.beginPath()
    for (let i = 1; i < points.length; i++) {
      const s = rows[i].sample
      if ((side === 'left' ? s.leftSource : s.rightSource) !== 'estimated') continue
      const a = points[i - 1][side],
        b = points[i][side]
      ctx.moveTo(a.x, a.y)
      ctx.lineTo((a.x + b.x) / 2, (a.y + b.y) / 2)
    }
    stroke(ctx, 'rgba(45,65,85,0.82)', 1.25)
  }
  path(
    ctx,
    points.map((p) => p.middle),
  )
  ctx.setLineDash([4, 6])
  stroke(ctx, 'rgba(24,44,65,0.7)', 1.25)
  ctx.setLineDash([])
}

export function drawRuns(ctx: CanvasRenderingContext2D, view: ViewData, project: Project, w: number, h: number) {
  const lines: Stroke[] = []
  const { runs, part, whole, ribbon } = view
  ctx.lineJoin = ctx.lineCap = 'round'
  const box = 24
  for (const run of runs) {
    for (const piece of run.parts) {
      const points = piece.samples.map(project)
      if (!points.some((p) => p.x >= -box && p.y >= -box && p.x <= w + box && p.y <= h + box)) continue
      lines.push({ run, points, part: piece })
      if (piece === part) continue
      const same = run.parts.includes(part)
      path(ctx, points)
      stroke(ctx, same ? INK : WINTER.groomed, same ? 5.5 : 3.5)
      if (!whole) {
        stroke(ctx, same ? WINTER.groomed : '#758ba6', same ? 3.5 : 1.25)
        continue
      }
      // A narrow centre line for every other section in the whole-hill view.
      for (let i = 1; i < points.length; i += 3) {
        path(ctx, points.slice(i - 1, i + 3))
        stroke(ctx, tiltColour(piece.samples[i].pull), 2)
      }
    }
  }
  band(ctx, ribbon, project)
  const first = part.samples[0],
    last = part.samples[part.samples.length - 1]
  const a = project(first),
    b = project(last)
  if (Math.hypot(a.x - b.x, a.y - b.y) > 90) {
    label(ctx, a, project(part.samples[1]), 'Top · ' + rise(first.y), w, h)
    label(ctx, b, project(part.samples[part.samples.length - 2]), 'End · ' + rise(last.y), w, h)
  } else dot(ctx, a, 5, INK)
  return lines
}

export function drawCursor(ctx: CanvasRenderingContext2D, rows: RibbonRow[], index: number, project: Project) {
  const a = rows[Math.floor(index)],
    b = rows[Math.ceil(index)],
    t = index % 1
  const between = (key: 'sample' | 'left' | 'right') => {
    const from = project(a[key]),
      to = project(b[key])
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
  }
  const p = between('sample')
  path(ctx, [widen(p, between('left')), widen(p, between('right'))])
  stroke(ctx, '#fff', 6)
  stroke(ctx, INK, 2.5)
  dot(ctx, p, 6, INK)
  dot(ctx, p, 2, '#fff')
}

export function drawTraces(ctx: CanvasRenderingContext2D, traces: Trace[], project: Project, until: number) {
  ctx.lineJoin = ctx.lineCap = 'round'
  const balls = traces.map(({ points, exit }) => {
    let end = project(points[0])
    ctx.beginPath()
    ctx.moveTo(end.x, end.y)
    for (let i = 1; i < points.length; i++) {
      const p = points[i],
        a = points[i - 1]
      const next = project(p)
      if (p.distance > until) {
        const t = (until - a.distance) / (p.distance - a.distance)
        end = { x: end.x + t * (next.x - end.x), y: end.y + t * (next.y - end.y) }
        ctx.lineTo(end.x, end.y)
        break
      }
      ctx.lineTo(next.x, next.y)
      end = next
    }
    const colour = exit === 'right' ? RIGHT : exit === 'left' ? LEFT : INK
    stroke(ctx, '#fff', 3.4)
    stroke(ctx, colour, 1.7)
    return { end, colour }
  })
  for (const { end, colour } of balls) {
    dot(ctx, end, 4, colour)
    ctx.beginPath()
    ctx.arc(end.x - 1, end.y - 1, 1.4, 0, 2 * Math.PI)
    ctx.fillStyle = 'rgba(255,255,255,0.7)'
    ctx.fill()
  }
}
