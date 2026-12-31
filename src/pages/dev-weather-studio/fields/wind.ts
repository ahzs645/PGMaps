import type { ForecastFrame } from '../forecast'
import { sampleWind as windAt } from '../forecast/sample'
import { intersects, inverseNorthing, mercatorNorthing, radians, type FieldView, type Label } from './view'

export { windAt }

// East and north are in m/s. Eastward angular displacement increases towards
// the poles. Apply a single visual time scale to both components, then let
// MapLibre project the resulting position with the current bearing and pitch.
export function displace(lng: number, lat: number, vector: { u: number; v: number }, scale: number) {
  return { lng: lng + (vector.u * scale) / Math.cos(lat * radians), lat: lat + vector.v * scale }
}

export function windBarb(speed: number) {
  const knots = 5 * Math.round((speed * 3.6) / 1.852 / 5)
  return { knots, flags: Math.floor(knots / 50), full: Math.floor((knots % 50) / 10), half: knots % 10 === 5 }
}

// In local coordinates the air is moving right. The arrow points downwind,
// while the barbed end of a station plot indicates the source direction.
function glyph(ctx: CanvasRenderingContext2D, speed: number, barb: boolean) {
  if (!barb) {
    const tip = 5 + Math.min(9, speed * 0.5)
    ctx.moveTo(-tip, 0)
    ctx.lineTo(tip, 0)
    ctx.moveTo(tip - 5, -3.5)
    ctx.lineTo(tip, 0)
    ctx.lineTo(tip - 5, 3.5)
    return
  }
  const { knots, flags, full, half } = windBarb(speed)
  if (!knots) {
    ctx.moveTo(3, 0)
    ctx.arc(0, 0, 3, 0, Math.PI * 2)
    return
  }
  // Jet-level winds may need three or more pennants. Keep every feather
  // attached to the staff without overrunning the neighbouring station.
  const length = Math.max(22, flags * 6 + 3 + (full + Number(half)) * 3.5)
  if (length > 30) ctx.scale(30 / length, 1)
  let x = -length / 2
  ctx.moveTo(length / 2, 0)
  ctx.lineTo(x, 0)
  for (let i = 0; i < flags; i++) {
    ctx.moveTo(x, 0)
    ctx.lineTo(x, -8)
    ctx.lineTo(x + 5, 0)
    ctx.closePath()
    x += 6
  }
  x += 3
  for (let i = 0; i < full; i++) {
    ctx.moveTo(x, 0)
    ctx.lineTo(x - 3, -8)
    x += 3.5
  }
  if (half) {
    if (!full && !flags) x += 3.5
    ctx.moveTo(x, 0)
    ctx.lineTo(x - 1.5, -4)
  }
}

// A world-anchored lattice moves with the map. Avoid unproject() for every
// barb: on a terrain map it performs a synchronous GPU read at each point.
export function drawWindGlyphs(
  ctx: CanvasRenderingContext2D,
  frame: ForecastFrame,
  view: FieldView,
  labels: Label[],
  density: number,
  barb: boolean,
) {
  const { west, east, north, south } = view.bounds
  const minY = mercatorNorthing(south),
    maxY = mercatorNorthing(north)
  const step = Math.max(
    ((barb ? 54 : 45) * view.degreesPerPixel) / Math.sqrt(density),
    (east - west) / 110,
    (maxY - minY) / 110,
  )
  const occupied = new Set<string>()
  const spacing = barb ? 34 : 25
  ctx.beginPath()
  for (let y = Math.ceil(minY / step) * step; y <= maxY; y += step) {
    const lat = inverseNorthing(y)
    for (let lng = Math.ceil(west / step) * step; lng <= east; lng += step) {
      const wind = windAt(frame, lng, lat)
      if (!wind) continue
      const point = view.project(lng, lat)
      const { x, y } = point
      if (x < 0 || x > view.width || y < 0 || y > view.height || intersects(point, labels, 13)) continue
      const slot = `${Math.floor(x / spacing)}:${Math.floor(y / spacing)}`
      if (occupied.has(slot)) continue
      occupied.add(slot)
      const speed = Math.hypot(wind.u, wind.v)
      const next = displace(lng, lat, wind, (2 * view.degreesPerPixel * Math.cos(lat * radians)) / Math.max(speed, 0.1))
      const target = view.project(next.lng, next.lat)
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(Math.atan2(target.y - y, target.x - x))
      if (lat < 0) ctx.scale(1, -1)
      glyph(ctx, speed, barb || speed < 0.25)
      ctx.restore()
    }
  }
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.lineWidth = 3
  ctx.strokeStyle = view.light ? 'rgba(255,255,255,.7)' : 'rgba(10,28,52,.45)'
  ctx.stroke()
  ctx.lineWidth = 1.4
  ctx.fillStyle = ctx.strokeStyle = view.light ? 'rgba(14,42,68,.92)' : 'rgba(252,255,255,.92)'
  if (barb) ctx.fill()
  ctx.stroke()
}
