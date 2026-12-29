import proj4 from 'proj4'
import { crsDefinition } from '../geo/projectedCrs'
import { displacement, SHEET_LIMITS, validPoint, type FieldSheet } from './fieldSheets'

type XY = [number, number]
type Corners = FieldSheet['corners']
export type GridBounds = { epsg: number; west: number; north: number; spanX: number; spanY: number }
const merc = proj4('EPSG:4326', 'EPSG:3857')
const at = (f: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor(f * n)))

/** Keep small sheets on their original corners. When the source grid curves in Mercator,
 * resample the display on a parallelogram so both MapLibre triangle splits agree.
 * Numeric samples stay in their source CRS, independent of the display reprojection. */
export function tiffGeometry(b: GridBounds, width: number, height: number) {
  const { epsg, west, north, spanX, spanY } = b
  const definition = crsDefinition(epsg)
  if (!definition) throw Error('Use WGS84, Web Mercator, BC Albers or a supported UTM zone.')
  const transform = proj4(definition, 'EPSG:4326')
  const toWorld = (pt: XY) => transform.forward(pt) as XY
  const east = west + spanX,
    south = north - spanY
  const original: Corners = [
    toWorld([west, north]),
    toWorld([east, north]),
    toWorld([east, south]),
    toWorld([west, south]),
  ]
  if (
    !original.every(validPoint) ||
    Math.max(...original.map((p) => p[0])) - Math.min(...original.map((p) => p[0])) >= 180
  )
    throw Error('Crop this map to a single area within the supported longitude and latitude range.')
  const errorM = displacement({ bbox: [west, south, east, north], corners: original, toWorld })
  if (errorM <= SHEET_LIMITS.displacementM)
    return { corners: original, errorM, index: (x: number, y: number) => y * width + x }
  const p = original.map((q) => merc.forward(q))
  // Equalize the diagonal midpoints without rotating the local grid.
  const cornersM = p.map((c, i) =>
    c.map((v, k) => v + ((i % 2 ? 1 : -1) * (p[0][k] + p[2][k] - p[1][k] - p[3][k])) / 4),
  )
  const corners = cornersM.map((q) => merc.inverse(q)) as Corners
  function source(u: number, v: number): XY {
    const coord = (k: number) =>
      cornersM[0][k] + u * (cornersM[1][k] - cornersM[0][k]) + v * (cornersM[3][k] - cornersM[0][k])
    const [x, y] = transform.inverse(merc.inverse([coord(0), coord(1)]))
    return [(x - west) / spanX, (north - y) / spanY]
  }
  for (let n = 8; n <= 128; n *= 2) {
    const side = n + 1
    const mesh = Array.from({ length: side * side }, (_, i) => source((i % side) / n, Math.floor(i / side) / n))
    function sample(i: number, k: number, u: number, v: number) {
      return (
        (1 - v) * ((1 - u) * mesh[i][k] + u * mesh[i + 1][k]) +
        v * ((1 - u) * mesh[i + side][k] + u * mesh[i + side + 1][k])
      )
    }
    let worst = 0
    // Check interpolation at the centre and each edge in ground units.
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++)
        for (const [u, v] of [
          [0.5, 0.5],
          [0, 0.5],
          [0.5, 0],
          [1, 0.5],
          [0.5, 1],
        ]) {
          const [a, b] = source((i + u) / n, (j + v) / n)
          const scale = epsg === 4326 ? 111700 : 1
          worst = Math.max(
            worst,
            scale *
              Math.hypot((sample(j * side + i, 0, u, v) - a) * spanX, (sample(j * side + i, 1, u, v) - b) * spanY),
          )
        }
    if (worst <= SHEET_LIMITS.displacementM) {
      return {
        corners,
        errorM: worst,
        index(x: number, y: number) {
          const gx = (n * (x + 0.5)) / width,
            gy = (n * (y + 0.5)) / height,
            i = Math.floor(gx),
            j = Math.floor(gy)
          const u = sample(j * side + i, 0, gx - i, gy - j),
            v = sample(j * side + i, 1, gx - i, gy - j)
          if (u < 0 || u >= 1 || v < 0 || v >= 1) return -1
          return at(v, height) * width + at(u, width)
        },
      }
    }
  }
  throw Error('Display error exceeds 3 m. Crop this area or reproject it to Web Mercator.')
}
