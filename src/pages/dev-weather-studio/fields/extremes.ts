import type { ForecastField, ForecastFrame } from '../forecast'
import { fieldLegend } from './scales'
import type { FieldView, Label, ScreenPoint } from './view'

type Sample = ScreenPoint & { value: number; distance: number }

// Use visible source samples only. A screen pixel might interpolate several
// forecast values, and neither interpolation nor zoom should create a record.
export function visibleExtremes(frame: ForecastFrame, field: ForecastField, view: FieldView) {
  const { grid } = frame
  const values = frame.fields[field]
  let min: Sample | null = null
  let max: Sample | null = null
  for (let i = 0; i < values.length; i++) {
    const value = values[i]
    if (!Number.isFinite(value) || (max && min && value < max.value && value > min.value)) continue
    const lng = grid.west + ((i % grid.width) * (grid.east - grid.west)) / (grid.width - 1)
    const lat = grid.north - (Math.floor(i / grid.width) * (grid.north - grid.south)) / (grid.height - 1)
    if (lng < view.bounds.west || lng > view.bounds.east || lat < view.bounds.south || lat > view.bounds.north) continue
    const { x, y } = view.project(lng, lat)
    if (!(x >= 0 && x <= view.width && y >= 0 && y <= view.height)) continue
    const distance = (x - view.width / 2) ** 2 + (y - view.height / 2) ** 2
    if (!min || value < min.value || (value === min.value && distance < min.distance)) min = { value, x, y, distance }
    if (!max || value > max.value || (value === max.value && distance < max.distance)) max = { value, x, y, distance }
  }
  if (!max || !min || max.value === min.value) return []
  const extrema = [{ ...max, kind: 'Max', color: view.light ? '#8a4300' : '#fdd078' }]
  if (['temperature', 'apparent', 'pressure', 'pressureAnomaly', 'humidity'].includes(field))
    extrema.push({ ...min, kind: 'Min', color: view.light ? '#0a5f78' : '#77e7ff' })
  return extrema
}

export function extremeLabels(
  ctx: CanvasRenderingContext2D,
  frame: ForecastFrame,
  field: ForecastField,
  view: FieldView,
  exclusions: Label[],
) {
  const unit = fieldLegend(field)!.unit
  const items: (ScreenPoint & { point: ScreenPoint & { color: string }; text: string; w: number })[] = []
  ctx.font = '600 11px system-ui, sans-serif'
  for (const point of visibleExtremes(frame, field, view)) {
    const text = `${point.kind} ${Number(point.value.toFixed(1))} ${unit}`
    const w = Math.ceil(ctx.measureText(text).width / 2) + 8
    const directions = [
      [1, -1],
      [-1, -1],
      [1, 1],
      [-1, 1],
      [0, -1],
      [0, 1],
    ]
    for (const [dx, dy] of directions) {
      const x = point.x + dx * (w + 12)
      const y = point.y + dy * 24
      if (x - w < 6 || y < 16 || x + w > view.width - 6 || y > view.height - 16) continue
      if (
        exclusions.some(
          (label) => Math.abs(label.x - x) < label.halfWidth + w + 3 && Math.abs(label.y - y) < label.halfHeight + 12,
        )
      )
        continue
      items.push({ point, text, x, y, w })
      exclusions.push({ x, y, halfWidth: w, halfHeight: 11 })
      break
    }
  }
  return () => {
    ctx.font = '600 11px system-ui, sans-serif'
    for (const { point, text, x, y, w } of items) {
      ctx.lineWidth = 1.5
      ctx.strokeStyle = ctx.fillStyle = view.light ? '#ffffff' : '#071b2e'
      ctx.beginPath()
      ctx.moveTo(point.x, point.y)
      ctx.lineTo(x, y)
      ctx.stroke()
      ctx.beginPath()
      ctx.roundRect(x - w, y - 10, w * 2, 20, 5)
      ctx.fill()
      ctx.fillStyle = point.color
      ctx.fillText(text, x, y)
      ctx.beginPath()
      ctx.arc(point.x, point.y, 4, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
  }
}
