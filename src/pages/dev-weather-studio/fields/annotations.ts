import { pictureInk } from '@/lib/theme/picture'
import type { ForecastFrame, ForecastGrid } from '../forecast'
import { displayContours, pressureCenters, type Isobar, type PressureCenter } from './pressure'
import type { FieldSettings } from './scales'
import { intersects, projectLine, softenOverCities, type FieldView, type Label, type ScreenPoint } from './view'
import { drawWindGlyphs } from './wind'
import { extremeLabels } from './extremes'
import { markRivers, riverCandidates } from './riverOutline'

function visible(view: FieldView, { x, y }: ScreenPoint, margin: number) {
  return x > margin && x < view.width - margin && y > margin && y < view.height - margin
}

function drawIsobars(
  ctx: CanvasRenderingContext2D,
  view: FieldView,
  contours: Isobar[],
  exclusions: Label[],
  interval: number,
) {
  const ink = pictureInk(!!view.light)
  const labels: (ScreenPoint & { angle: number; value: number })[] = []
  const spacing = exclusions.slice()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  for (const major of [true, false]) {
    ctx.beginPath()
    for (const { points, value } of contours) {
      if ((value % (interval * 2) === 0) !== major) continue
      for (const projected of projectLine(view, points)) {
        let previous = projected[0]
        ctx.moveTo(previous.x, previous.y)
        // Stagger the first label on adjacent levels, then repeat along the
        // line in screen units. Arc length outside the viewport is irrelevant.
        let remaining = 70 + (value % 7) * 18
        for (let i = 1; i < projected.length; i++) {
          const point = projected[i]
          const dx = point.x - previous.x
          const dy = point.y - previous.y
          const distance = Math.hypot(dx, dy)
          if (distance > 4 * (view.width + view.height)) {
            ctx.moveTo(point.x, point.y)
          } else {
            const next = projected[i + 1]
            if (next && distance < 32)
              ctx.quadraticCurveTo(point.x, point.y, (point.x + next.x) / 2, (point.y + next.y) / 2)
            else ctx.lineTo(point.x, point.y)
            if (visible(view, previous, -30) || visible(view, point, -30)) {
              while (remaining <= distance && distance > 0) {
                const x = previous.x + (dx * remaining) / distance
                const y = previous.y + (dy * remaining) / distance
                remaining += 65
                if (!visible(view, { x, y }, 22) || intersects({ x, y }, spacing, 22)) continue
                labels.push({ x, y, angle: Math.atan2(dy, dx) + (dx < 0 ? Math.PI : 0), value })
                spacing.push({ x, y, halfWidth: 80, halfHeight: 62 })
                exclusions.push({ x, y, halfWidth: 17, halfHeight: 15 })
                remaining += 380
              }
              remaining -= distance
            }
          }
          previous = point
        }
      }
    }
    ctx.lineWidth = major ? 2.7 : 2
    ctx.strokeStyle = view.light ? 'rgba(255,255,255,.5)' : 'rgba(4,21,40,.24)'
    ctx.stroke()
    ctx.lineWidth = major ? 1.15 : 0.8
    ctx.strokeStyle = `rgba(${view.light ? '14,42,68' : '248,252,255'},${major ? 0.76 : 0.57})`
    ctx.stroke()
  }
  softenOverCities(ctx, view.cities)
  ctx.font = '600 10px system-ui, sans-serif'
  for (const { x, y, angle, value } of labels) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    const width = value < 1000 ? 26 : 32
    ctx.fillStyle = view.light ? 'rgba(255,255,255,.86)' : 'rgba(10,28,49,.80)'
    ctx.beginPath()
    ctx.roundRect(-width / 2, -7, width, 14, 4)
    ctx.fill()
    ctx.fillStyle = ink.text
    ctx.fillText(String(value), 0, 0)
    ctx.restore()
  }
}

type PressureGeometry = {
  grid: ForecastGrid
  pressure: Float32Array
  interval: number
  contours: Isobar[] | null
  centers: PressureCenter[] | null
}

export function weatherAnnotations(frame: ForecastFrame, settings: FieldSettings, previous?: PressureGeometry | null) {
  const { grid, fields } = frame
  const pressure = fields.pressure
  const { interval } = settings
  // Keep only the current pressure geometry. An altitude or density change
  // shouldn't retrace an entire global grid of unchanged isobars.
  const reuse = previous?.grid === grid && previous.pressure === pressure ? previous : null
  const contours = settings.isobars
    ? ((reuse?.interval === interval ? reuse.contours : null) ?? displayContours(grid, pressure, interval))
    : null
  const rivers = settings.rivers && settings.scalar === 'ivt' ? riverCandidates(frame) : null
  const centers = settings.centers ? (reuse?.centers ?? pressureCenters(grid, pressure)) : null

  function draw(ctx: CanvasRenderingContext2D, view: FieldView) {
    ctx.clearRect(0, 0, view.width, view.height)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const exclusions = view.cities.concat(view.controls ?? [])
    const markers = []
    for (const { position, kind, value } of centers ?? []) {
      const point = view.project(...position)
      if (!visible(view, point, 25) || intersects(point, exclusions, 20)) continue
      markers.push({ ...point, kind, value })
      exclusions.push({ x: point.x, y: point.y, halfWidth: 61, halfHeight: 57 })
    }
    const drawRivers = rivers?.length ? markRivers(ctx, rivers, view, exclusions) : null
    const drawExtremes =
      settings.extremes && settings.scalar !== 'none'
        ? extremeLabels(ctx, frame, settings.scalar, view, exclusions)
        : null
    if (contours?.length) drawIsobars(ctx, view, contours, exclusions, interval)
    if (settings.wind === 'arrows' || settings.wind === 'barbs') {
      drawWindGlyphs(ctx, frame, view, exclusions, settings.density, settings.wind === 'barbs')
    }
    for (const { kind, value, x, y } of markers) {
      ctx.font = '900 30px system-ui, sans-serif'
      ctx.lineWidth = 4.5
      ctx.strokeStyle = '#ffffff'
      ctx.strokeText(kind, x, y)
      ctx.fillStyle = kind === 'H' ? '#1b58c7' : '#d92345'
      ctx.fillText(kind, x, y)
      ctx.font = '700 12px system-ui, sans-serif'
      ctx.lineWidth = 3
      const ink = pictureInk(!!view.light)
      ctx.strokeStyle = ink.halo
      const label = String(Math.round(value))
      ctx.strokeText(label, x, y + 20)
      ctx.fillStyle = ink.text
      ctx.fillText(label, x, y + 20)
    }
    drawRivers?.()
    drawExtremes?.()
  }
  return { grid, pressure, interval, contours, centers, draw }
}
