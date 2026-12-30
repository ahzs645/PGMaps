import type { Map as MapLibreMap } from 'maplibre-gl'

export const pens = {
  pen: 'Highlighter',
  arrow: 'Arrow',
  label: 'Text label',
  cold: 'Cold front',
  warm: 'Warm front',
  stationary: 'Stationary front',
  occluded: 'Occluded front',
}

export type Pen = keyof typeof pens
export type Point = [number, number]
export type Stroke = { pen: Pen; points: Point[]; label?: string }

// Storm marks are screen-relative. Map marks follow geographic positions during camera tours.
export function anchor([x, y]: Point, map: MapLibreMap | null, width: number, height: number): Point {
  if (!map) return [x / width, y / height]
  const { lng, lat } = map.unproject([x, y])
  return [lng, lat]
}

export function projectStroke(points: Point[], map: MapLibreMap | null, width: number, height: number): Point[] {
  if (!map) return points.map(([x, y]) => [x * width, y * height])
  let previous = map.getCenter().lng
  return points.map(([lng, lat]) => {
    // Keep adjoining vertices in the same world copy across the date line.
    previous = lng + 360 * Math.round((previous - lng) / 360)
    const { x, y } = map.project([previous, lat])
    return [x, y]
  })
}

const cold = '#459aff'
const warm = '#ff525a'
const occluded = '#da90ff'
const marker = '#ffeb70'
const spacing = 30

// A high zoom can stretch a short front across millions of pixels. Advance by the
// full distance, but only visit symbols near the viewport.
export function* frontMarks(points: Point[], width: number, height: number) {
  let offset = 0
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1]
    const dx = points[i][0] - x
    const dy = points[i][1] - y
    const length = Math.hypot(dx, dy)
    if (!length || !Number.isFinite(length)) continue
    const along = ((width / 2 - x) * dx + (height / 2 - y) * dy) / length
    const radius = Math.hypot(width, height) / 2 + spacing
    const start = Math.max(0, along - radius)
    const end = Math.min(length, along + radius)
    const first = Math.ceil((offset + start) / spacing - 0.5)
    const last = Math.ceil((offset + end) / spacing - 0.5)
    // Perspective projection can diverge near a pitched map's horizon.
    // At that scale n++ may no longer advance a floating-point value.
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) continue
    for (let n = first; n < last; n++) {
      const t = ((n + 0.5) * spacing - offset) / length
      yield { x: x + t * dx, y: y + t * dy, angle: Math.atan2(dy, dx), even: n % 2 === 0 }
    }
    offset += length
  }
}

export function drawInk(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  map: MapLibreMap | null,
  width: number,
  height: number,
) {
  const { pen } = stroke
  const points = projectStroke(stroke.points, map, width, height)
  if (pen === 'label' && stroke.label && points.length) {
    const [x, y] = points[0]
    ctx.save()
    ctx.font = '600 14px system-ui, sans-serif'
    const labelWidth = Math.min(width - 16, ctx.measureText(stroke.label).width + 20)
    const left = Math.min(Math.max(8, x - labelWidth / 2), width - labelWidth - 8)
    if (x >= 0 && x < width && y >= 0 && y < height) {
      const top = y < 42 ? y + 8 : y - 36
      ctx.fillStyle = '#07111cec'
      ctx.fillRect(left, top, labelWidth, 28)
      ctx.fillStyle = marker
      ctx.beginPath()
      ctx.arc(x, y, 4, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.fillText(stroke.label, left + 10, top + 19, labelWidth - 20)
    }
    ctx.restore()
    return
  }
  if (points.length < 2 || !points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))) return

  ctx.save()
  ctx.lineWidth = 3
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.shadowColor = '#031022'
  ctx.shadowBlur = 4
  ctx.strokeStyle =
    pen === 'cold' || pen === 'stationary' ? cold : pen === 'warm' ? warm : pen === 'occluded' ? occluded : marker
  ctx.beginPath()
  ctx.moveTo(...points[0])
  for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i])
  ctx.stroke()
  if (pen === 'stationary') {
    ctx.strokeStyle = warm
    ctx.setLineDash([spacing, spacing])
    ctx.lineDashOffset = spacing
    ctx.stroke()
    ctx.setLineDash([])
  }
  if (pen === 'arrow') {
    const [x, y] = points[points.length - 1]
    const [x0, y0] = points[0]
    ctx.translate(x, y)
    ctx.rotate(Math.atan2(y - y0, x - x0))
    ctx.beginPath()
    ctx.moveTo(-14, -7)
    ctx.lineTo(0, 0)
    ctx.lineTo(-14, 7)
    ctx.stroke()
  } else if (pen !== 'pen') {
    for (const { x, y, angle, even } of frontMarks(points, width, height)) {
      const triangle = pen === 'cold' || (pen !== 'warm' && even)
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(angle)
      if (pen === 'stationary' && !triangle) ctx.scale(1, -1)
      ctx.fillStyle = pen === 'occluded' ? occluded : triangle ? cold : warm
      ctx.beginPath()
      if (triangle) {
        ctx.moveTo(-8, 0)
        ctx.lineTo(0, -13)
        ctx.lineTo(8, 0)
      } else {
        ctx.arc(0, 0, 9, Math.PI, 2 * Math.PI)
      }
      ctx.fill()
      ctx.restore()
    }
  }
  ctx.restore()
}
