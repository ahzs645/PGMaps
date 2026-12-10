import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { Shape } from '@/lib/geo/albersOverlay'
import type { ComparisonSide } from './parcelComparison'

const colours = ['#bae6fd', '#bbf7d0', '#fecdd3', '#fed7aa', '#ddd6fe', '#fde68a', '#a5f3fc', '#fbcfe8']
export function zoneColor(code: string) {
  const hash = Array.from(code).reduce((value, c) => (31 * value + c.charCodeAt(0)) >>> 0, 0)
  return colours[hash % colours.length]
}
const polygons = (shape: Shape) => (shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates)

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
  let west = Infinity,
    east = -Infinity,
    south = Infinity,
    north = -Infinity
  for (const shape of extentShapes)
    for (const polygon of polygons(shape))
      for (const ring of polygon) {
        for (const [lon, lat] of ring) {
          const [x, y] = lngLatToAlbers(lon, lat)
          west = Math.min(west, x)
          east = Math.max(east, x)
          south = Math.min(south, y)
          north = Math.max(north, y)
        }
      }
  const padding = 26
  const scale = Math.min(
    (width - 2 * padding) / Math.max(1, east - west),
    (height - 2 * padding) / Math.max(1, north - south),
  )
  const trace = (shape: Shape) => {
    context.beginPath()
    for (const polygon of polygons(shape))
      for (const ring of polygon) {
        ring.forEach(([lon, lat], i) => {
          const [x, y] = lngLatToAlbers(lon, lat)
          const px = width / 2 + (x - (west + east) / 2) * scale
          const py = height / 2 - (y - (north + south) / 2) * scale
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
  const length = 10 ** Math.floor(Math.log10(width / (scale * 3)))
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
