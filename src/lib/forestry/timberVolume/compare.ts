/**
 * Two estimates over the ground both cover: a polygon estimate (VRI, an imported stand layer) and a
 * raster one, cell by cell where the raster has a value and the polygon under the cell's centre has a
 * density. Totals over each method's own support can differ only because one covers more, or denser,
 * ground; these cannot. A difference is still between quantities as each defines them: compare
 * definitions before reading it as error. DOM and network free.
 */
import type { Shape } from '@/lib/geo/albersOverlay'
import { crsProjection, type RasterWindow } from '@/lib/rasterSources/window'
import { cellsInside } from './rasterArea'

export interface CommonFootprint {
  ha: number
  polygonM3: number
  rasterM3: number
}

type Ring = GeoJSON.Position[]
const rings = (s: Shape): Ring[][] => (s.type === 'Polygon' ? [s.coordinates] : s.coordinates)

/** Even–odd point in polygon over a shape's parts and holes. */
export function contains(shape: Shape, x: number, y: number) {
  let inside = false
  for (const polygon of rings(shape))
    for (const ring of polygon)
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i],
          [xj, yj] = ring[j]
        if (yi > y !== yj > y && x < xi + ((y - yi) * (xj - xi)) / (yj - yi)) inside = !inside
      }
  return inside
}

export function box(shape: Shape): [number, number, number, number] {
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const polygon of rings(shape))
    for (const [x, y] of polygon[0]) {
      w = Math.min(w, x)
      e = Math.max(e, x)
      s = Math.min(s, y)
      n = Math.max(n, y)
    }
  return [w, s, e, n]
}

export function commonFootprint(
  pieces: readonly { geometry: Shape; density: number | null }[],
  windows: readonly RasterWindow[],
  shape: Shape,
  { scale = 1, nodata = [] }: { scale?: number; nodata?: readonly number[] } = {},
): CommonFootprint {
  const withDensity = pieces.filter((p) => p.density !== null).map((p) => ({ ...p, box: box(p.geometry) }))
  let ha = 0,
    polygonM3 = 0,
    rasterM3 = 0
  for (const cell of cellsInside(windows, shape)) {
    const v = cell.value
    if (!Number.isFinite(v) || v < 0 || v === cell.window.nodata || nodata.includes(v)) continue
    const w = cell.window
    const c = cell.index % w.width,
      r = Math.floor(cell.index / w.width)
    const xy = [w.corner[0] + (c + 0.5) * w.cell[0], w.corner[1] + (r + 0.5) * w.cell[1]]
    const [lon, lat] = w.epsg === 4326 ? xy : crsProjection(w.epsg).inverse(xy)
    const piece = withDensity.find(
      (p) => lon >= p.box[0] && lon <= p.box[2] && lat >= p.box[1] && lat <= p.box[3] && contains(p.geometry, lon, lat),
    )
    if (!piece) continue
    ha += cell.cellHa
    polygonM3 += piece.density! * cell.cellHa
    rasterM3 += v * scale * cell.cellHa
  }
  return { ha, polygonM3, rasterM3 }
}
