/**
 * Meta CHM v2 saved for GIS: the source's own cells over an area, clipped to it, as a GeoTIFF that
 * ArcGIS Pro and QGIS open drawn in the plan's colours.
 *
 * The raster is the source grid, never resampled: EPSG:3857 (Web Mercator), one byte a cell, heights
 * in whole metres as the source gives them, never corrected. 0 is both "no canopy" and no data in the
 * source; cells outside the area are `CHM_EXPORT_NODATA`. An area too large for full resolution is
 * read from a COG overview (each halves the resolution), and the file says which.
 *
 * Beside the GeoTIFF: an ArcGIS colour map (`.clr`) and a QGIS style (`.qml`), both named after it so
 * each program picks its own up, and a README. DOM and network free: the caller reads the cells
 * (`readMetaChm`) and passes geotiff.js's writer in.
 */
import type { RasterClass } from '@/lib/forestry/blockSheet/styles'
import { ETH_CHM_CREDIT } from './canopySources'
import { canopyClassOf } from './chmView'
import {
  mercatorPixel,
  META_CHM_CREDIT,
  META_CHM_TILE_BITS,
  META_CHM_TILE_ZOOM,
  type CanopyGrid,
  type LonLatBounds,
} from './metaChm'

/** Cells outside the area. 0 cannot be used: the source writes it for "no canopy". */
export const CHM_EXPORT_NODATA = 255
/** The most cells one file holds (one byte each); a larger area is read from an overview. */
export const CHM_EXPORT_MAX_PIXELS = 64_000_000
/** Overviews tried before an area is refused: 5 halvings is about 22 m cells. */
export const CHM_EXPORT_MAX_OVERVIEW = 5
/** Each side of a road's centreline that its corridor keeps, metres. */
export const CHM_EXPORT_ROAD_BUFFER_M = 60

const EARTH_CIRCUMFERENCE_M = 40_075_016.685_578_49

type Ring = readonly (readonly number[])[]

/** What to save: polygons (a block, a drawn area, a box) or a line with the ground either side. */
export type ChmExportShape =
  | { type: 'Polygon'; coordinates: readonly Ring[] }
  | { type: 'MultiPolygon'; coordinates: readonly (readonly Ring[])[] }
  | { type: 'Corridor'; line: Ring; bufferM: number }

export interface ChmExportArea {
  id: string
  name: string
  shape: ChmExportShape
}

/** The lon/lat box of a shape, a corridor widened by its buffer. */
export function chmExportBounds(shape: ChmExportShape): LonLatBounds {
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

/** The cells a read of `bounds` at `overview` takes, as `readMetaChm` counts them. */
export function chmWindowSize(bounds: LonLatBounds, overview: number) {
  const zoom = META_CHM_TILE_ZOOM + META_CHM_TILE_BITS - overview
  const [w, s, e, n] = bounds
  const [fx0, fy0] = mercatorPixel(w, n, zoom)
  const [fx1, fy1] = mercatorPixel(e, s, zoom)
  const width = Math.ceil(fx1) - Math.floor(fx0)
  const height = Math.ceil(fy1) - Math.floor(fy0)
  const cellM = (EARTH_CIRCUMFERENCE_M / 2 ** zoom) * Math.cos((((s + n) / 2) * Math.PI) / 180)
  return { zoom, width, height, cellM }
}

/**
 * The finest read of `bounds` that fits `maxPixels`: full resolution where it fits, else the first
 * overview that does. Null when even `CHM_EXPORT_MAX_OVERVIEW` is too large.
 */
export function chmExportLevel(bounds: LonLatBounds, maxPixels = CHM_EXPORT_MAX_PIXELS) {
  for (let overview = 0; overview <= CHM_EXPORT_MAX_OVERVIEW; overview++) {
    const size = chmWindowSize(bounds, overview)
    if (size.width > 0 && size.height > 0 && size.width * size.height <= maxPixels) return { overview, ...size }
  }
  return null
}

/**
 * A grid of cells to clip, on any lon/lat-addressable grid: Meta CHM v2's Mercator window or ETH's
 * lon/lat one. `cellOf` gives a point's cell coordinates (x right, y down, cell (0, 0) at the window's
 * corner); `cellSizeM` is a cell's ground size across and down at the window's latitude.
 */
export interface ClipGrid {
  width: number
  height: number
  data: Uint8Array
  cellOf: (lon: number, lat: number) => [number, number]
  cellSizeM: [number, number]
}

/** A Meta CHM v2 window as a grid to clip. Mercator cells are square on the ground. */
export function mercatorClipGrid(grid: CanopyGrid): ClipGrid {
  return {
    width: grid.width,
    height: grid.height,
    data: grid.data,
    cellOf: (lon, lat) => {
      const [x, y] = mercatorPixel(lon, lat, grid.zoom)
      return [x - grid.x0, y - grid.y0]
    },
    cellSizeM: [grid.cellM, grid.cellM],
  }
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
    // In metres from the segment's start.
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

/**
 * The grid with every cell outside the shape set to `CHM_EXPORT_NODATA`, in place, and how many cells
 * the shape keeps. A cell is in when its centre is.
 */
export function clipCanopyGrid(window: CanopyGrid | ClipGrid, shape: ChmExportShape) {
  const grid = 'cellOf' in window ? window : mercatorClipGrid(window)
  const toCells = (ring: Ring) => ring.map(([lon, lat]) => grid.cellOf(lon, lat))
  const inside = new Uint8Array(grid.width * grid.height)
  if (shape.type === 'Corridor') fillCorridor(grid, toCells(shape.line), shape.bufferM, inside)
  else {
    const polygons = shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates
    fillRings(grid, polygons.flat().map(toCells), inside)
  }
  let kept = 0
  for (let i = 0; i < inside.length; i++) {
    if (inside[i]) kept++
    else grid.data[i] = CHM_EXPORT_NODATA
  }
  return { cells: kept }
}

/**
 * geotiff.js's `writeArrayBuffer` metadata for the grid: EPSG:3857, the cell's top-left corner at the
 * window's (pixel is area), the no-data value. The writer writes one byte a cell, uncompressed.
 */
export function chmGeoTiffMetadata(grid: CanopyGrid) {
  const size = EARTH_CIRCUMFERENCE_M / 2 ** grid.zoom
  const half = EARTH_CIRCUMFERENCE_M / 2
  return {
    width: grid.width,
    height: grid.height,
    BitsPerSample: [8],
    SampleFormat: [1],
    SamplesPerPixel: [1],
    PhotometricInterpretation: 1,
    ModelPixelScale: [size, size, 0],
    ModelTiepoint: [0, 0, 0, grid.x0 * size - half, half - grid.y0 * size, 0],
    GTModelTypeGeoKey: 1,
    GTRasterTypeGeoKey: 1,
    ProjectedCSTypeGeoKey: 3857,
    ProjLinearUnitsGeoKey: 9001,
    GeoKeyDirectory: [1, 1, 0, 4, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, 3857, 3076, 0, 1, 9001],
    GDAL_NODATA: String(CHM_EXPORT_NODATA),
  }
}

/** geotiff.js metadata for an ETH window: its own lon/lat grid (EPSG:4326), pixel is area. */
export function ethGeoTiffMetadata(window: {
  width: number
  height: number
  col0: number
  row0: number
  cellDeg: number
}) {
  return {
    width: window.width,
    height: window.height,
    BitsPerSample: [8],
    SampleFormat: [1],
    SamplesPerPixel: [1],
    PhotometricInterpretation: 1,
    ModelPixelScale: [window.cellDeg, window.cellDeg, 0],
    ModelTiepoint: [0, 0, 0, -180 + window.col0 * window.cellDeg, 84 - window.row0 * window.cellDeg, 0],
    GTModelTypeGeoKey: 2,
    GTRasterTypeGeoKey: 1,
    GeographicTypeGeoKey: 4326,
    GeoKeyDirectory: [1, 1, 0, 3, 1024, 0, 1, 2, 1025, 0, 1, 1, 2048, 0, 1, 4326],
    GDAL_NODATA: String(CHM_EXPORT_NODATA),
  }
}

/** The colours by height, as the plan draws them: every whole metre that is drawn, its class colour. */
function drawnHeights(classes: readonly RasterClass[]) {
  const rows: { value: number; color: string }[] = []
  for (let v = 1; v < CHM_EXPORT_NODATA; v++) {
    const color = canopyClassOf(v, classes)?.color
    if (color) rows.push({ value: v, color })
  }
  return rows
}
const rgbText = (hex: string) => {
  const v = parseInt(hex.slice(1), 16)
  return `${(v >> 16) & 255} ${(v >> 8) & 255} ${v & 255}`
}

/**
 * An ArcGIS colour map (`.clr`): one line a height, `value red green blue`. Heights it leaves out
 * (under 5 m, no canopy, outside the area) draw as no colour.
 */
export function chmColourMap(classes: readonly RasterClass[]) {
  return drawnHeights(classes)
    .map(({ value, color }) => `${value} ${rgbText(color)}`)
    .join('\r\n')
    .concat('\r\n')
}

const xml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * A QGIS style (`.qml`): a discrete pseudocolour in the classes, each item its class's upper bound
 * (QGIS colours a cell by the first item at or over it, as the classes run: `min < height <= max`).
 * The clear class is drawn fully transparent; no-data is the file's own.
 */
export function chmQgisStyle(classes: readonly RasterClass[]) {
  const items = classes.map((c) => {
    const value = c.max ?? CHM_EXPORT_NODATA - 1
    const label = c.label.replace(/\s*-\s*/, '–')
    return c.color
      ? `          <item alpha="255" value="${value}" label="${xml(label)} m" color="${c.color}"/>`
      : `          <item alpha="0" value="${value}" label="${xml(label)} m (clear)" color="#ffffff"/>`
  })
  return `<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>
<qgis version="3.28" styleCategories="Symbology">
  <pipe>
    <rasterrenderer type="singlebandpseudocolor" band="1" opacity="1" alphaBand="-1" classificationMin="0" classificationMax="${CHM_EXPORT_NODATA - 1}" nodataColor="">
      <rastershader>
        <colorrampshader colorRampType="DISCRETE" classificationMode="1" clip="0" minimumValue="0" maximumValue="${CHM_EXPORT_NODATA - 1}" labelPrecision="0">
${items.join('\n')}
        </colorrampshader>
      </rastershader>
    </rasterrenderer>
  </pipe>
</qgis>
`
}

/** A file name from an area's name: letters, digits, dashes and underscores, after the source's prefix. */
export function chmFileStem(name: string, prefix = 'chm-v2') {
  const stem = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `${prefix}_${stem || 'area'}`
}

export interface ChmExportFileNote {
  stem: string
  name: string
  width: number
  height: number
  /** A cell's ground size across and down, metres. */
  cellSizeM: [number, number]
  overview: number
  cells: number
  imagery?: string
}

/** What a README says of each source the files can come from. */
const README_SOURCES = {
  'meta-chm-v2': {
    title: 'Canopy height (Meta CHM v2), saved from PGMaps road design',
    grid: [
      '  The grid is the source grid, EPSG:3857 (WGS 84 / Pseudo-Mercator), never resampled. ArcGIS Pro and',
      '  QGIS draw it in place over BC Albers; project it with nearest-neighbour resampling if you need it in',
      '  EPSG:3005 cells.',
    ],
    zero: '  0 is both "no canopy" and "no data" in the source.',
    about: [
      '  A model\u2019s prediction from satellite imagery, not a laser measurement. Near Prince George its',
      '  canopy cover matched airborne LiDAR well (r 0.93), but its heights read low by an amount that',
      '  changes from site to site (7.9 m low at 093G086, 0.5 m on a licensee LiDAR sheet). The imagery is',
      '  several years old: cuts since then still show as forest. Evidence for review only.',
    ],
    credit: `  ${META_CHM_CREDIT}.`,
  },
  'eth-2020': {
    title: 'Canopy height (ETH Global Canopy Height 2020), saved from PGMaps road design',
    grid: [
      '  The grid is the source grid, EPSG:4326 (WGS 84 longitude and latitude, 0.3 arc-second cells at the',
      '  finest level: about 9 m north-south and 5 m east-west here), never resampled. ArcGIS Pro and QGIS',
      '  draw it in place; project it with nearest-neighbour resampling if you need it in EPSG:3005 cells.',
    ],
    zero: '  0 is no canopy; cells the source has no data for are 0 too.',
    about: [
      '  A model\u2019s prediction for 2020 from Sentinel-2 imagery trained on GEDI laser footprints (Lang et',
      '  al. 2023, Nature Ecology & Evolution), not a laser measurement. 10 m cells smooth single crowns and',
      '  narrow openings; cuts since 2020 still show as forest. Evidence for review only.',
    ],
    credit: `  ${ETH_CHM_CREDIT}.`,
  },
} as const

/** A cell's size as words: `0.7 m`, or `5.4 x 9.3 m` where it is not square. */
export function cellText([x, y]: readonly [number, number]) {
  return Math.abs(x - y) < 0.05 * Math.max(x, y) ? `${x.toFixed(1)} m` : `${x.toFixed(1)} x ${y.toFixed(1)} m`
}

/** The README beside the files: what they hold and how to open them. */
export function chmExportReadme(
  files: readonly ChmExportFileNote[],
  { classesNote, source = 'meta-chm-v2' }: { classesNote: string; source?: keyof typeof README_SOURCES },
) {
  const about = README_SOURCES[source]
  const lines = [
    about.title,
    '',
    'Files',
    ...files.map(
      (f) =>
        `  ${f.stem}.tif  ${f.name}: ${f.width} x ${f.height} cells of about ${cellText(f.cellSizeM)}` +
        `${f.overview ? ` (overview ${f.overview}: the source halved ${f.overview} time${f.overview > 1 ? 's' : ''} to fit)` : ' (full resolution)'}` +
        `, ${((f.cells * f.cellSizeM[0] * f.cellSizeM[1]) / 10_000).toFixed(2)} ha inside the area` +
        `${f.imagery ? `, imagery ${f.imagery}` : ''}.`,
    ),
    '',
    'What the cells are',
    '  Canopy height in whole metres, one byte a cell, as the source gives it: never corrected.',
    about.zero,
    `  ${CHM_EXPORT_NODATA} is no data: outside the area you chose.`,
    ...about.grid,
    '',
    'Colours',
    `  ${classesNote}`,
    '  ArcGIS Pro: the .clr colour map beside each GeoTIFF is the plan\u2019s colours. If the layer opens grey,',
    '  Symbology > Primary symbology: Colormap (or Unique Values) > import the .clr.',
    '  QGIS: the .qml beside each GeoTIFF is loaded as the layer\u2019s style when it is added.',
    '',
    'About the source',
    ...about.about,
    '',
    about.credit,
    '  Licence: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Keep this credit with any map made',
    '  from these files.',
    '',
  ]
  return lines.join('\r\n')
}
