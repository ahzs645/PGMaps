import proj4 from 'proj4'
import { crsDefinition } from '../geo/projectedCrs'

export const TIFF_LIMITS = {
  bytes: 512 * 1024 * 1024,
  pixels: 268435456,
  side: 65536,
  samples: 4194304,
  blockBytes: 16 * 1024 * 1024,
}
export type ElevationGrid = {
  width: number
  height: number
  west: number
  north: number
  dx: number
  dy: number
  epsg: number
  unit: string
  min: number
  max: number
  reduced: boolean
  missing: number
}
// One little-endian float per sampled cell in the original projection. A NaN is a hole, never sea level.
export type Elevation = { grid: ElevationGrid; bytes: Uint8Array }
export function validGrid(g: ElevationGrid, crs: string) {
  return (
    !!g &&
    [g.width, g.height].every((n) => Number.isInteger(n) && n >= 128 && n <= 4096) &&
    g.width * g.height <= TIFF_LIMITS.samples &&
    Number.isInteger(g.missing) &&
    g.missing >= 0 &&
    g.missing < g.width * g.height &&
    Number.isInteger(g.epsg) &&
    crs === 'EPSG:' + g.epsg &&
    !!crsDefinition(g.epsg) &&
    [g.west, g.north, g.dx, g.dy, g.min, g.max].every(Number.isFinite) &&
    g.dx > 0 &&
    g.dy > 0 &&
    g.min <= g.max &&
    typeof g.unit === 'string' &&
    /^[a-zA-Z0-9 ._/-]{0,24}$/.test(g.unit) &&
    typeof g.reduced === 'boolean'
  )
}
export function gridOffset(g: ElevationGrid, lon: number, lat: number) {
  const [x, y] = g.epsg === 4326 ? [lon, lat] : proj4('EPSG:4326', crsDefinition(g.epsg)!, [lon, lat])
  const i = Math.floor((x - g.west) / g.dx),
    j = Math.floor((g.north - y) / g.dy)
  if (i >= 0 && i < g.width && j >= 0 && j < g.height) return 4 * (j * g.width + i)
}
export function gridSpacing(g: ElevationGrid) {
  const geographic = g.epsg === 4326
  const x = geographic ? g.dx * 111320 * Math.cos(((g.north - (g.height * g.dy) / 2) * Math.PI) / 180) : g.dx
  const y = geographic ? g.dy * 111320 : g.dy
  const label = (n: number) => n.toFixed(n < 1 ? 2 : 1)
  return (geographic ? '≈ ' : '') + label(x) + (label(x) === label(y) ? '' : ' × ' + label(y)) + ' m grid'
}
export function gridRange(g: ElevationGrid) {
  return (
    g.min.toFixed(1) + ' – ' + g.max.toFixed(1) + ' ' + (g.unit || 'source units') + (g.reduced ? ' · sampled' : '')
  )
}
export function gridReading(g: ElevationGrid, value: number) {
  return Number.isFinite(value)
    ? (g.reduced ? 'Sampled elevation ' : 'Elevation ') + value.toFixed(2) + ' ' + (g.unit || 'source units')
    : 'No elevation data here'
}
