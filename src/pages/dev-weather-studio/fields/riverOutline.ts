import { atmosphericRivers, type RiverCandidate } from './rivers'
import { projectLine, type FieldView, type Label, type ScreenPoint } from './view'
import type { ForecastFrame } from '../forecast/types'

const cache = new WeakMap<Float32Array, RiverCandidate[]>()

/** Analyse the complete native grid before clipping the outlines to the current map. */
export function riverCandidates({ grid, fields }: ForecastFrame) {
  const cached = cache.get(fields.ivt)
  if (cached) return cached
  const result = atmosphericRivers(grid, fields.ivt)
  cache.set(fields.ivt, result)
  return result
}

function labelPoint(candidate: RiverCandidate, view: FieldView, exclusions: Label[], w: number) {
  const { west, south, east, north } = view.bounds
  function available([lng, lat]: RiverCandidate['label']) {
    if (lng < west || lng > east || lat < south || lat > north) return
    const point = view.project(lng, lat)
    const { x, y } = point
    if (!(x > w + 4 && x < view.width - w - 4 && y > 16 && y < view.height - 16)) return
    if (exclusions.some((b) => Math.abs(x - b.x) < b.halfWidth + w + 3 && Math.abs(y - b.y) < b.halfHeight + 12)) return
    return point
  }
  const preferred = available(candidate.label)
  if (preferred) return preferred

  // A long band can cross the screen while its geographic centre is far
  // outside the view. The visible centre can itself land in a gap, so pick
  // the nearest unobstructed sample from this same connected component.
  const points: ScreenPoint[] = []
  let sx = 0
  let sy = 0
  for (const anchor of candidate.anchors ?? []) {
    const point = available(anchor)
    if (!point) continue
    points.push(point)
    sx += point.x
    sy += point.y
  }
  if (!points.length) return
  const cx = sx / points.length
  const cy = sy / points.length
  const distance = (p: ScreenPoint) => (p.x - cx) ** 2 + (p.y - cy) ** 2
  return points.reduce((best, p) => (distance(p) < distance(best) ? p : best))
}

/** Keep the supported footprint, gaps and islands. Do not smooth narrow necks across missing cells. */
export function markRivers(
  ctx: CanvasRenderingContext2D,
  candidates: RiverCandidate[],
  view: FieldView,
  exclusions: Label[],
) {
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.font = '600 11px system-ui, sans-serif'
  const line = view.light ? '#8a4300' : '#ffdf90'
  const labels: { x: number; y: number; text: string; open: boolean; w: number }[] = []
  for (const candidate of candidates) {
    const open = candidate.touchesEdge || candidate.touchesMissing
    ctx.beginPath()
    for (const ring of candidate.outline) {
      for (const part of projectLine(view, ring)) {
        ctx.moveTo(part[0].x, part[0].y)
        for (let i = 1; i < part.length; i++) ctx.lineTo(part[i].x, part[i].y)
      }
    }
    ctx.setLineDash(open ? [6, 4] : [])
    ctx.strokeStyle = view.light ? '#ffffffdc' : '#09283adc'
    ctx.lineWidth = 4
    ctx.stroke()
    ctx.strokeStyle = line
    ctx.lineWidth = 1.8
    ctx.stroke()

    const text = 'AR candidate'
    const w = Math.ceil(ctx.measureText(text).width / 2) + 9
    const point = labelPoint(candidate, view, exclusions, w)
    if (!point) continue
    const { x, y } = point
    exclusions.push({ x, y, halfWidth: w, halfHeight: 12 })
    labels.push({ x, y, w, text, open })
  }
  ctx.restore()

  return () => {
    ctx.save()
    ctx.font = '600 11px system-ui, sans-serif'
    for (const { x, y, w, text, open } of labels) {
      ctx.fillStyle = view.light ? '#fffffff2' : '#082339ed'
      ctx.beginPath()
      ctx.roundRect(x - w, y - 10, w * 2, 20, 5)
      ctx.fill()
      ctx.lineWidth = 1
      ctx.setLineDash(open ? [4, 3] : [])
      ctx.strokeStyle = ctx.fillStyle = line
      ctx.stroke()
      ctx.fillText(text, x, y)
    }
    ctx.restore()
  }
}
