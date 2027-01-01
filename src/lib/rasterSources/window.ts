/**
 * Cells read from a source over an area, on the source's own grid in its own CRS: what the map draws
 * (at its four corners), what a block is clipped to, and what Save for GIS writes, never resampled.
 * DOM and network free. A saved file is written by `src/lib/geotiff/writeGeoTiff.ts` in the format the
 * person chose (`windowGeoTiffAs`), or uncompressed by geotiff.js's `writeArrayBuffer`, passed in.
 */
import proj4, { type Converter } from 'proj4'
import { crsDefinition } from '@/lib/geo/projectedCrs'
import { writeGeoTiff, type TiffCodecs, type TiffFormat } from '@/lib/geotiff/writeGeoTiff'
import type { RasterValues } from './types'

export type LonLatBounds = [west: number, south: number, east: number, north: number]
export type Ring = readonly (readonly number[])[]

export interface RasterWindow {
  /** The CRS of the grid: 4326, 3857 or a projected code `crsDefinition` knows. */
  epsg: number
  /** Outer corner of cell (0, 0), in the CRS. */
  corner: [number, number]
  /** Cell size across and down in the CRS (down negative for a north-up grid). */
  cell: [number, number]
  width: number
  height: number
  data: Uint8Array | Uint16Array | Float32Array
  /** The file's no-data value, if it declares one. */
  nodata: number | null
  /** How many times the source was halved to fit (0: its own cells). */
  overview: number
  /** The files the cells came from. */
  sources: string[]
}

const projections = new Map<number, Converter>()
/** lon/lat ↔ a CRS. */
export function crsProjection(epsg: number) {
  let projection = projections.get(epsg)
  if (projection) return projection
  const definition = crsDefinition(epsg)
  if (!definition) throw Error(`EPSG:${epsg} is not a CRS PGMaps reads; use WGS 84, Web Mercator, UTM or BC Albers.`)
  projection = proj4('EPSG:4326', definition)
  projections.set(epsg, projection)
  return projection
}

/** The window's cell coordinates (x right, y down from its corner) of a lon/lat. */
export function windowCellOf(window: Pick<RasterWindow, 'epsg' | 'corner' | 'cell'>) {
  const projection = crsProjection(window.epsg)
  return (lon: number, lat: number): [number, number] => {
    const [x, y] = window.epsg === 4326 ? [lon, lat] : projection.forward([lon, lat])
    return [(x - window.corner[0]) / window.cell[0], (y - window.corner[1]) / window.cell[1]]
  }
}

/** The window's four outer corners in lon/lat: north-west, north-east, south-east, south-west. */
export function windowCorners(window: Pick<RasterWindow, 'epsg' | 'corner' | 'cell' | 'width' | 'height'>) {
  const projection = crsProjection(window.epsg)
  const [x0, y0] = window.corner
  const x1 = x0 + window.width * window.cell[0],
    y1 = y0 + window.height * window.cell[1]
  return (
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ] as [number, number][]
  ).map((xy) => (window.epsg === 4326 ? xy : (projection.inverse(xy) as [number, number]))) as [
    [number, number],
    [number, number],
    [number, number],
    [number, number],
  ]
}

/** A box in a CRS that holds a lon/lat box: its edges sampled, since a projected box is curved. */
export function boundsInCrs(bounds: LonLatBounds, epsg: number): [number, number, number, number] {
  if (epsg === 4326) return [...bounds]
  const projection = crsProjection(epsg)
  const [w, s, e, n] = bounds
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i <= 8; i++) {
    const t = i / 8
    for (const [lon, lat] of [
      [w + (e - w) * t, s],
      [w + (e - w) * t, n],
      [w, s + (n - s) * t],
      [e, s + (n - s) * t],
    ]) {
      const [x, y] = projection.forward([lon, lat])
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x)
      y1 = Math.max(y1, y)
    }
  }
  return [x0, y0, x1, y1]
}

/** A cell's ground size across and down at a latitude, metres. */
export function windowCellSizeM(window: Pick<RasterWindow, 'epsg' | 'cell'>, lat: number): [number, number] {
  const [sx, sy] = window.cell.map(Math.abs)
  if (window.epsg === 4326) return [sx * 111_320 * Math.cos((lat * Math.PI) / 180), sy * 111_132]
  if (window.epsg === 3857) {
    const k = Math.cos((lat * Math.PI) / 180)
    return [sx * k, sy * k]
  }
  return [sx, sy]
}

/** What an area to clip to is: polygons, or a line with the ground either side. */
export type ClipShape =
  | { type: 'Polygon'; coordinates: readonly Ring[] }
  | { type: 'MultiPolygon'; coordinates: readonly (readonly Ring[])[] }
  | { type: 'Corridor'; line: Ring; bufferM: number }

/** Cells to clip: their cell coordinates of a lon/lat, and a cell's ground size. */
export interface ClipGrid {
  width: number
  height: number
  cellOf: (lon: number, lat: number) => [number, number]
  cellSizeM: [number, number]
}

/** Marks every cell whose centre is inside the rings (even–odd, so holes stay out). */
function fillRings(grid: ClipGrid, rings: [number, number][][], inside: Uint8Array) {
  const xs: number[] = []
  for (let r = 0; r < grid.height; r++) {
    const y = r + 0.5
    xs.length = 0
    for (const ring of rings)
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i],
          [xj, yj] = ring[j]
        if (yi > y !== yj > y) xs.push(xi + ((y - yi) * (xj - xi)) / (yj - yi))
      }
    xs.sort((a, b) => a - b)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil(xs[k] - 0.5))
      const c1 = Math.min(grid.width - 1, Math.ceil(xs[k + 1] - 0.5) - 1)
      for (let c = c0; c <= c1; c++) inside[r * grid.width + c] = 1
    }
  }
}

/** Marks every cell whose centre lies within `bufferM` of the line, measured on the ground. */
function fillCorridor(grid: ClipGrid, line: [number, number][], bufferM: number, inside: Uint8Array) {
  const [mx, my] = grid.cellSizeM
  const rx = bufferM / mx,
    ry = bufferM / my
  const r2 = bufferM * bufferM
  const segments = line.length === 1 ? [[line[0], line[0]]] : line.slice(1).map((p, i) => [line[i], p])
  for (const [[ax, ay], [bx, by]] of segments) {
    const dx = (bx - ax) * mx,
      dy = (by - ay) * my
    const length2 = dx * dx + dy * dy
    const c0 = Math.max(0, Math.floor(Math.min(ax, bx) - rx))
    const c1 = Math.min(grid.width - 1, Math.ceil(Math.max(ax, bx) + rx))
    const r0 = Math.max(0, Math.floor(Math.min(ay, by) - ry))
    const r1 = Math.min(grid.height - 1, Math.ceil(Math.max(ay, by) + ry))
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const px = (c + 0.5 - ax) * mx,
          py = (r + 0.5 - ay) * my
        const t = length2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / length2)) : 0
        const ex = px - t * dx,
          ey = py - t * dy
        if (ex * ex + ey * ey <= r2) inside[r * grid.width + c] = 1
      }
  }
}

/** Which cells of a grid the shape keeps: 1 where a cell's centre is in it. */
export function clipMask(grid: ClipGrid, shape: ClipShape): Uint8Array {
  const toCells = (ring: Ring) => ring.map(([lon, lat]) => grid.cellOf(lon, lat))
  const inside = new Uint8Array(grid.width * grid.height)
  if (shape.type === 'Corridor') fillCorridor(grid, toCells(shape.line), shape.bufferM, inside)
  else {
    const polygons = shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates
    fillRings(grid, polygons.flat().map(toCells), inside)
  }
  return inside
}

/** The lon/lat box of a shape, a corridor widened by its buffer. */
export function shapeBounds(shape: ClipShape): LonLatBounds {
  const points =
    shape.type === 'Polygon'
      ? shape.coordinates.flat()
      : shape.type === 'MultiPolygon'
        ? shape.coordinates.flat(2)
        : shape.line
  if (!points.length) throw Error('The area has no points.')
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [lon, lat] of points) {
    w = Math.min(w, lon)
    e = Math.max(e, lon)
    s = Math.min(s, lat)
    n = Math.max(n, lat)
  }
  if (shape.type === 'Corridor') {
    const dLat = shape.bufferM / 111_320
    const dLon = shape.bufferM / (111_320 * Math.cos((((s + n) / 2) * Math.PI) / 180))
    ;[w, s, e, n] = [w - dLon, s - dLat, e + dLon, n + dLat]
  }
  return [w, s, e, n]
}

/** The no-data written outside the area, by cell type: a value no source here stores. */
export const SAVE_NODATA: Record<RasterValues['type'], number> = { uint8: 255, uint16: 65_535, float32: -9999 }

/**
 * A window clipped to a shape, in place: every cell whose centre is outside set to `nodata`. Returns
 * how many cells the shape keeps.
 */
export function clipWindow(window: RasterWindow, shape: ClipShape, nodata: number) {
  const lat = (shapeBounds(shape)[1] + shapeBounds(shape)[3]) / 2
  const inside = clipMask(
    {
      width: window.width,
      height: window.height,
      cellOf: windowCellOf(window),
      cellSizeM: windowCellSizeM(window, lat),
    },
    shape,
  )
  let kept = 0
  for (let i = 0; i < inside.length; i++) {
    if (inside[i]) kept++
    else window.data[i] = nodata
  }
  return { cells: kept }
}

type Writer = (values: ArrayLike<number>, metadata: Record<string, unknown>) => ArrayBuffer
type Reader = (
  buffer: ArrayBuffer,
) => Promise<{ getImage(): Promise<{ fileDirectory: { StripOffsets: ArrayLike<number> } }> }>

/** geotiff.js keys placing a window: its CRS, its corner (pixel is area), its cell. */
export function windowGeoKeys(window: Pick<RasterWindow, 'epsg' | 'corner' | 'cell'>) {
  const [sx, sy] = window.cell
  const place = {
    ModelPixelScale: [Math.abs(sx), Math.abs(sy), 0],
    ModelTiepoint: [0, 0, 0, window.corner[0], window.corner[1], 0],
  }
  if (window.epsg === 4326)
    return {
      ...place,
      GTModelTypeGeoKey: 2,
      GTRasterTypeGeoKey: 1,
      GeographicTypeGeoKey: 4326,
      GeoKeyDirectory: [1, 1, 0, 3, 1024, 0, 1, 2, 1025, 0, 1, 1, 2048, 0, 1, 4326],
    }
  return {
    ...place,
    GTModelTypeGeoKey: 1,
    GTRasterTypeGeoKey: 1,
    ProjectedCSTypeGeoKey: window.epsg,
    ProjLinearUnitsGeoKey: 9001,
    GeoKeyDirectory: [1, 1, 0, 4, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, window.epsg, 3076, 0, 1, 9001],
  }
}

/**
 * A window as a tiled GeoTIFF of its own cell type in a chosen format (`src/lib/geotiff/tiffFormats.ts`),
 * with `nodata`, on its own grid and CRS.
 */
export function windowGeoTiffAs(
  window: RasterWindow,
  type: RasterValues['type'],
  nodata: number,
  format: TiffFormat,
  band: { description?: string; unit?: string; scale?: number; offset?: number } = {},
  codecs?: TiffCodecs,
): Uint8Array {
  const Ctor = type === 'uint8' ? Uint8Array : type === 'uint16' ? Uint16Array : Float32Array
  const values = window.data instanceof Ctor ? window.data : Ctor.from(window.data)
  return writeGeoTiff(
    {
      width: window.width,
      height: window.height,
      values,
      west: window.corner[0],
      north: window.corner[1],
      cellX: Math.abs(window.cell[0]),
      cellY: Math.abs(window.cell[1]),
      epsg: window.epsg,
      nodata,
      ...band,
    },
    format,
    undefined,
    codecs,
  )
}

/**
 * A window as a GeoTIFF of its own cell type, uncompressed, with `nodata`. geotiff.js 2 writes byte
 * cells only, so a wider type is written as its header with byte cells, then its strip replaced (the
 * way `hrdem.ts` writes Float32).
 */
export async function windowGeoTiff(
  window: RasterWindow,
  type: RasterValues['type'],
  nodata: number,
  { write, read }: { write: Writer; read: Reader },
): Promise<ArrayBuffer> {
  const count = window.width * window.height
  const bytes = type === 'uint8' ? 1 : type === 'uint16' ? 2 : 4
  const keys = {
    width: window.width,
    height: window.height,
    BitsPerSample: [bytes * 8],
    SampleFormat: [type === 'float32' ? 3 : 1],
    SamplesPerPixel: [1],
    PhotometricInterpretation: 1,
    ...windowGeoKeys(window),
    GDAL_NODATA: String(nodata),
  }
  if (type === 'uint8') return write(window.data, keys)
  const header = write(new Uint8Array(count), { ...keys, StripByteCounts: [count * bytes] })
  const image = await (await read(header)).getImage()
  const offset = Number(image.fileDirectory.StripOffsets[0])
  const out = new Uint8Array(offset + count * bytes)
  out.set(new Uint8Array(header).subarray(0, offset))
  const view = new DataView(out.buffer)
  const little = view.getUint16(0) === 0x4949
  for (let i = 0; i < count; i++) {
    const v = window.data[i]
    if (type === 'uint16') view.setUint16(offset + i * 2, v, little)
    else view.setFloat32(offset + i * 4, v, little)
  }
  return out.buffer
}
