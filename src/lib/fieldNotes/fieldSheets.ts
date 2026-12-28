import type { MapFrame } from '@/lib/geoPdf/georeference'
import { PDF_LIMITS, type Box, type XY } from '@/lib/geoPdf/types'
import { validGrid, type ElevationGrid } from './elevationGrid'

export const SHEET_LIMITS = { bytes: 32_000_000, pixels: 9_000_000, side: 4096, displacementM: 3 }
export type FieldSheet = {
  /** Original saved sheets were all PDF pages. */
  format?: 'geotiff'
  grid?: ElevationGrid
  id: string
  name: string
  page: number
  crs: string
  corners: MapFrame['corners']
  errorM: number
  addedAt: string
  bytes: number
}
export const sheetFile = (sheet: FieldSheet) => sheet.id + '.jpg'
export const sheetLabel = (s: FieldSheet) =>
  s.name + (s.grid ? ' · Elevation' : s.format === 'geotiff' ? ' · GeoTIFF' : ' · p. ' + s.page)
export function boundsOf(points: readonly XY[]): Box {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}
export function validPoint(p: unknown): p is XY {
  return Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) < 85
}
export function validSheet(s: FieldSheet) {
  return (
    !!s &&
    (s.grid === undefined || (s.format === 'geotiff' && validGrid(s.grid, s.crs))) &&
    (s.format === undefined || (s.format === 'geotiff' && s.page === 1 && s.errorM <= SHEET_LIMITS.displacementM)) &&
    typeof s.id === 'string' &&
    /^[0-9a-f-]{36}$/i.test(s.id) &&
    typeof s.name === 'string' &&
    s.name.length <= 180 &&
    typeof s.crs === 'string' &&
    s.crs.length <= 160 &&
    Number.isInteger(s.page) &&
    s.page >= 1 &&
    s.page <= PDF_LIMITS.pages &&
    Number.isFinite(s.errorM) &&
    s.errorM >= 0 &&
    s.errorM <= PDF_LIMITS.registrationErrorM + SHEET_LIMITS.displacementM &&
    Number.isSafeInteger(s.bytes) &&
    s.bytes > 0 &&
    typeof s.addedAt === 'string' &&
    Number.isFinite(Date.parse(s.addedAt)) &&
    Array.isArray(s.corners) &&
    s.corners.length === 4 &&
    s.corners.every(validPoint)
  )
}
const rad = Math.PI / 180
const mercator = ([lon, lat]: XY): XY => [lon * rad, Math.asinh(Math.tan(lat * rad))]
export function onSheet(s: Pick<FieldSheet, 'corners'>, point: XY) {
  const [x, y] = mercator(point)
  const c = s.corners.map(mercator)
  const cross = c.map(([a, b], i) => {
    const [u, v] = c[(i + 1) % 4]
    return (x - a) * (v - b) - (y - b) * (u - a)
  })
  return cross.every((t) => t >= 0) || cross.every((t) => t <= 0)
}

// MapLibre draws a quadrilateral as two triangles in Web Mercator. Bound the mismatch
// with the PDF's projected grid for either diagonal, including the edges and centre.
export function displacement(frame: Pick<MapFrame, 'bbox' | 'corners' | 'toWorld'>) {
  const [left, bottom, right, top] = frame.bbox
  const c = frame.corners.map(mercator)
  let worst = 0
  for (let i = 0; i <= 6; i++)
    for (let j = 0; j <= 6; j++) {
      const u = i / 6,
        v = j / 6
      const actual = frame.toWorld([left + (right - left) * u, top - (top - bottom) * v])
      if (!validPoint(actual)) throw Error('This map extends outside the supported latitude or longitude range.')
      const [x, y] = mercator(actual)
      const metres = 6378137 * Math.cos(actual[1] * rad)
      for (const weights of [
        u >= v ? [1 - u, u - v, v, 0] : [1 - v, 0, u, v - u],
        u + v <= 1 ? [1 - u - v, u, 0, v] : [0, 1 - v, u + v - 1, 1 - u],
      ]) {
        const value = (k: number) => weights.reduce((sum, w, n) => sum + w * c[n][k], 0)
        worst = Math.max(worst, metres * Math.hypot(x - value(0), y - value(1)))
      }
    }
  return worst
}
export function checkSize(bytes: number) {
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > SHEET_LIMITS.bytes)
    throw Error('Choose a non-empty PDF up to 32 MB.')
}
export async function inspectSheets(data: Uint8Array, loadReader = () => import('@/lib/geoPdf/georeference')) {
  checkSize(data.byteLength)
  // The PDF reader and pdf-lib behind it are loaded when a sheet is inspected, not with this file: PGMaps Field
  // imports the sheet rules above as it starts, and they were a tenth of what its bundle evaluated then.
  const { readMapFrames } = await loadReader()
  const { frames, pageLayout, notices } = await readMapFrames(data)
  const pages = frames.map((frame) => {
    const { crop, media, rotation } = pageLayout(frame.page)
    const x = Math.max(media.x, crop.x),
      y = Math.max(media.y, crop.y)
    const right = Math.min(media.x + media.width, crop.x + crop.width),
      top = Math.min(media.y + media.height, crop.y + crop.height)
    const [l, b, r, t] = frame.bbox
    if (rotation !== 0 || !(x <= l && y <= b && r <= right && t <= top))
      throw Error(
        'Page ' + frame.page + ' is rotated or cuts off the map. Export a flat, unrotated page with a full map frame.',
      )
    if (!frame.corners.every(validPoint)) throw Error('Invalid map corners.')
    const deviation = displacement(frame)
    if (
      !Number.isFinite(frame.registrationErrorM) ||
      !Number.isFinite(deviation) ||
      deviation > SHEET_LIMITS.displacementM
    )
      throw Error('Page ' + frame.page + ' cannot be placed reliably. Export a smaller area or use Web Mercator.')
    const w = r - l,
      h = t - b
    const scale = Math.min(SHEET_LIMITS.side / Math.max(w, h), Math.sqrt(SHEET_LIMITS.pixels / (w * h)))
    const width = Math.floor(w * scale),
      height = Math.floor(h * scale)
    if (Math.min(width, height) < 128) throw Error('The map frame is too narrow to display.')
    const box: Box = [(l - x) / (right - x), (top - t) / (top - y), w / (right - x), h / (top - y)]
    return {
      width,
      height,
      box,
      registration: {
        page: frame.page,
        crs: frame.crs.slice(0, 160),
        corners: frame.corners,
        errorM: frame.registrationErrorM + deviation,
      },
    }
  })
  return { pages, notices }
}
