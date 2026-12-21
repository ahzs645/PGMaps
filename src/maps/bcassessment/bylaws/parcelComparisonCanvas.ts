import { parcelDrawing, polygons, zoneColor } from './parcelDrawing'
import type { Shape } from '@/lib/geo/albersOverlay'
import type { ComparisonSide } from './parcelComparison'

export { zoneColor }

export function drawParcelComparisonMap(
  canvas: HTMLCanvasElement,
  side: ComparisonSide,
  extentShapes: Shape[],
  overlay?: Shape | null,
) {
  const context = canvas.getContext('2d')
  if (!context) return
  const width = canvas.width
  const height = canvas.height
  context.fillStyle = '#f8fafc'
  context.fillRect(0, 0, width, height)
  if (!extentShapes.length) return
  const { project, length, scale } = parcelDrawing(extentShapes, width, height)
  const trace = (shape: Shape) => {
    context.beginPath()
    for (const polygon of polygons(shape))
      for (const ring of polygon) {
        ring.forEach(([lon, lat], i) => {
          const [px, py] = project(lon, lat)
          if (i) context.lineTo(px, py)
          else context.moveTo(px, py)
        })
        context.closePath()
      }
  }
  for (const zone of side.zoning) {
    context.fillStyle = zoneColor(zone.code)
    trace(zone.geometry)
    context.fill('evenodd')
  }
  context.strokeStyle = '#1e3a5f'
  context.lineWidth = 2
  for (const { geometry } of side.parcels) {
    trace(geometry)
    context.stroke()
  }
  if (overlay) {
    context.strokeStyle = '#9d174d'
    context.setLineDash([6, 4])
    trace(overlay)
    context.stroke()
    context.setLineDash([])
  }

  context.strokeStyle = '#334155'
  context.fillStyle = '#334155'
  context.lineWidth = 2
  context.font = '12px sans-serif'
  context.beginPath()
  context.moveTo(12, height - 11)
  context.lineTo(12 + length * scale, height - 11)
  context.stroke()
  context.fillText(`${length} m`, 12, height - 15)
  context.fillText('Grid N ↑', width - 60, 17)
}
