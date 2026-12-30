import type { Map as MapLibreMap } from 'maplibre-gl'
import type { ForecastBounds, ForecastGrid } from '../forecast'

export type ScreenPoint = { x: number; y: number }
export type Label = ScreenPoint & { halfWidth: number; halfHeight: number }

export interface FieldView {
  width: number
  height: number
  degreesPerPixel: number
  /** North-up, unpitched Mercator camera, with terrain disabled. */
  flat?: boolean
  /** Draw for a light map: dark lines with a pale edge. */
  light?: boolean
  bounds: ForecastBounds
  project: (lng: number, lat: number) => ScreenPoint
  cities: Label[]
  controls?: Label[]
}

export const radians = Math.PI / 180

export function mercatorNorthing(lat: number) {
  return Math.asinh(Math.tan(lat * radians)) / radians
}
export function inverseNorthing(y: number) {
  return Math.atan(Math.sinh(y * radians)) / radians
}

// Map controls and collapsed legends are different sizes on phones and in
// presentation mode. Base collision boxes on their actual location.
function mapControls(canvas: HTMLCanvasElement) {
  const stage = canvas.closest('.ws-stage')
  if (!stage) return []
  const bounds = canvas.getBoundingClientRect()
  const controls: Label[] = []
  const selector = '.ws-map-tools, .ws-map-zoom, .ws-caption, .ws-legend, .maplibregl-ctrl-attrib'
  for (const element of stage.querySelectorAll(selector)) {
    const { left, top, width, height } = element.getBoundingClientRect()
    if (!width || !height) continue
    controls.push({
      x: left - bounds.left + width / 2,
      y: top - bounds.top + height / 2,
      halfWidth: width / 2,
      halfHeight: height / 2,
    })
  }
  return controls
}

// Trim segments in geographic space before projection. At high zoom a single
// forecast cell can span many screens with both endpoints out of view.
export function projectLine(view: FieldView, points: [number, number][]) {
  const { west, east, south, north } = view.bounds
  const lines: ScreenPoint[][] = []
  if (west >= east || south >= north) return lines
  let line: ScreenPoint[] | undefined
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1]
    const [x1, y1] = points[i]
    if (Math.max(x, x1) < west || Math.min(x, x1) > east || Math.max(y, y1) < south || Math.min(y, y1) > north) {
      line = undefined
      continue
    }
    const dx = x1 - x
    const dy = y1 - y
    const start = Math.max(0, dx ? ((dx > 0 ? west : east) - x) / dx : 0, dy ? ((dy > 0 ? south : north) - y) / dy : 0)
    const end = Math.min(1, dx ? ((dx > 0 ? east : west) - x) / dx : 1, dy ? ((dy > 0 ? north : south) - y) / dy : 1)
    if (start >= end) {
      line = undefined
      continue
    }
    if (!line || start > 0) {
      line = [view.project(x + start * dx, y + start * dy)]
      lines.push(line)
    }
    line.push(view.project(x + end * dx, y + end * dy))
    if (end < 1) line = undefined
  }
  return lines
}

export function readFieldView(map: MapLibreMap, grid: ForecastGrid, light = false): FieldView {
  const { clientWidth: width, clientHeight: height } = map.getCanvas()
  const camera = map.getBounds()
  const center = map.getCenter().lng
  const offset = map.getRenderWorldCopies() ? Math.round((center - (grid.east + grid.west) / 2) / 360) * 360 : 0
  const bounds = {
    west: Math.max(grid.west, camera.getWest() - offset),
    east: Math.min(grid.east, camera.getEast() - offset),
    south: Math.max(grid.south, camera.getSouth()),
    north: Math.min(grid.north, camera.getNorth()),
  }
  const project = (lng: number, lat: number) => map.project([lng + offset, lat])
  const cities: Label[] = []
  if (map.style && map.getLayer('studio-cities')) {
    const features = map.queryRenderedFeatures({ layers: ['studio-cities'] })
    for (const feature of features) {
      if (feature.geometry.type !== 'Point') continue
      const [lng, lat] = feature.geometry.coordinates
      const { x, y } = project(lng, lat)
      const name = String(feature.properties?.name ?? '')
      cities.push({ x, y, halfWidth: 6 + name.length * 3.6, halfHeight: 10 })
    }
  }
  return {
    width,
    height,
    degreesPerPixel: 360 / (512 * 2 ** map.getZoom()),
    flat:
      map.getPitch() === 0 &&
      map.getBearing() === 0 &&
      map.getRoll() === 0 &&
      !map.getTerrain() &&
      (map.getProjection()?.type ?? 'mercator') === 'mercator',
    light,
    bounds,
    project,
    cities,
    controls: mapControls(map.getCanvas()),
  }
}

export function intersects(point: ScreenPoint, labels: Label[], padding: number) {
  return labels.some(
    ({ x, y, halfWidth, halfHeight }) =>
      Math.abs(point.x - x) < halfWidth + padding && Math.abs(point.y - y) < halfHeight + padding,
  )
}

export function softenOverCities(ctx: CanvasRenderingContext2D, cities: Label[]) {
  ctx.save()
  ctx.globalCompositeOperation = 'destination-out'
  ctx.fillStyle = 'rgba(0,0,0,.8)'
  for (const { x, y, halfWidth, halfHeight } of cities) {
    ctx.fillRect(x - halfWidth, y - halfHeight, halfWidth * 2, halfHeight * 2)
  }
  ctx.restore()
}
