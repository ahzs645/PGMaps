import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { Shape } from '@/lib/geo/albersOverlay'
const colours = ['#bae6fd', '#bbf7d0', '#fecdd3', '#fed7aa', '#ddd6fe', '#fde68a', '#a5f3fc', '#fbcfe8']
export function zoneColor(code: string) {
  const hash = Array.from(code).reduce((value, c) => (31 * value + c.charCodeAt(0)) >>> 0, 0)
  return colours[hash % colours.length]
}
export const polygons = (shape: Shape) => (shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates)

/** One BC Albers extent for both dates. A changed lot always keeps its position and scale. */
export function parcelDrawing(extentShapes: Shape[], width: number, height: number) {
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
  const length = 10 ** Math.floor(Math.log10(width / (scale * 3)))
  return {
    length,
    scale,
    project(lon: number, lat: number): [number, number] {
      const [x, y] = lngLatToAlbers(lon, lat)
      const px = width / 2 + (x - (west + east) / 2) * scale
      const py = height / 2 - (y - (north + south) / 2) * scale

      return [px, py]
    },
  }
}
