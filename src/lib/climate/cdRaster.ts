/**
 * An area's yearly climate series from cd's published ERA5-Land rasters (NewGraphEnvironment/cd, MIT;
 * the STAC catalog at `CD_CATALOG_URL`, CC BY 4.0 data: one 0.1° GeoTIFF per variable and period, one
 * band per year). As `cd_extract()` does it: keep the cells whose centres fall inside the area
 * (`terra::crop(mask = TRUE)`), average them without weights, round to 4 places. Ported from cd's
 * `R/cd_extract.R` and `cd_crop.R` (see `NOTICE-CD.md`). Pure: the raster is passed in.
 */
import type { YearSeries } from './climateDeparture'

export const CD_CATALOG_URL = 'https://stac-era5-land.s3.us-west-2.amazonaws.com/catalog.json'
export const cdRasterUrl = (variable: string, period: string) =>
  `https://stac-era5-land.s3.us-west-2.amazonaws.com/${variable}_${period}.tif`

/** A north-up lon/lat grid window: `origin` is the top-left corner, `resY` negative. */
export interface CdGrid {
  width: number
  height: number
  originX: number
  originY: number
  resX: number
  resY: number
  years: number[]
  /** Band `b`'s values, row-major over the window. */
  band: (b: number) => ArrayLike<number>
}

type Ring = number[][]
type Area = GeoJSON.Polygon | GeoJSON.MultiPolygon

/** The band years from a GeoTIFF's `GDAL_METADATA` (`<Item name="DESCRIPTION" sample="0">1950</Item>`). */
export function bandYears(gdalMetadata: string, bands: number): number[] {
  const years: number[] = Array(bands).fill(NaN)
  for (const m of gdalMetadata.matchAll(/<Item name="DESCRIPTION" sample="(\d+)"[^>]*>\s*(\d{4})\s*<\/Item>/g))
    if (Number(m[1]) < bands) years[Number(m[1])] = Number(m[2])
  if (years.some((y) => !Number.isFinite(y))) throw Error('The raster does not name a year for every band.')
  return years
}

function inRing(x: number, y: number, ring: Ring): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i],
      [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

const polygonsOf = (area: Area): Ring[][] =>
  area.type === 'Polygon' ? [area.coordinates as Ring[]] : (area.coordinates as Ring[][])

/** Whether a lon/lat point lies inside the area (holes respected). */
export function inArea(x: number, y: number, area: Area): boolean {
  return polygonsOf(area).some(([outer, ...holes]) => inRing(x, y, outer) && !holes.some((h) => inRing(x, y, h)))
}

/** The area's [west, south, east, north]. */
export function areaBounds(area: Area): [number, number, number, number] {
  let w = Infinity,
    s = Infinity,
    e = -Infinity,
    n = -Infinity
  for (const polygon of polygonsOf(area))
    for (const [x, y] of polygon[0]) {
      w = Math.min(w, x)
      e = Math.max(e, x)
      s = Math.min(s, y)
      n = Math.max(n, y)
    }
  return [w, s, e, n]
}

/** The pixel window [x0, y0, x1, y1) of a full grid that covers `bounds`, snapped outward. */
export function windowFor(
  bounds: [number, number, number, number],
  full: Pick<CdGrid, 'width' | 'height' | 'originX' | 'originY' | 'resX' | 'resY'>,
): [number, number, number, number] {
  const [w, s, e, n] = bounds
  // A bound on a cell edge reads as 0.9999999 cells: snap within a billionth of a cell to the edge.
  const down = (v: number) => Math.floor(v + 1e-9)
  const up = (v: number) => Math.ceil(v - 1e-9)
  const x0 = Math.max(0, down((w - full.originX) / full.resX))
  const x1 = Math.min(full.width, up((e - full.originX) / full.resX))
  const y0 = Math.max(0, down((n - full.originY) / full.resY))
  const y1 = Math.min(full.height, up((s - full.originY) / full.resY))
  return [x0, y0, Math.max(x0, x1), Math.max(y0, y1)]
}

/** Indices (row-major in the window) of the cells whose centres are inside the area. */
export function cellsInArea(grid: CdGrid, area: Area): number[] {
  const cells: number[] = []
  for (let r = 0; r < grid.height; r++) {
    const y = grid.originY + (r + 0.5) * grid.resY
    for (let c = 0; c < grid.width; c++) {
      const x = grid.originX + (c + 0.5) * grid.resX
      if (inArea(x, y, area)) cells.push(r * grid.width + c)
    }
  }
  return cells
}

export interface AreaSeries extends YearSeries {
  /** Cells averaged: 0 when the area is smaller than a cell's spacing and holds no centre. */
  cells: number
}

/** The area's mean per year over the cells inside it, rounded to 4 places as cd stores it. */
export function areaMeanSeries(grid: CdGrid, area: Area): AreaSeries {
  const cells = cellsInArea(grid, area)
  const values = grid.years.map((_, b) => {
    const band = grid.band(b)
    let sum = 0,
      n = 0
    for (const i of cells) {
      const v = band[i]
      if (Number.isFinite(v)) {
        sum += v
        n++
      }
    }
    return n ? Math.round((sum / n) * 1e4) / 1e4 : null
  })
  return { years: grid.years, values, cells: cells.length }
}

/** The subset of geotiff.js this reader uses. */
export interface GeoTiffImageLike {
  getWidth(): number
  getHeight(): number
  getSamplesPerPixel(): number
  getOrigin(): number[]
  getResolution(): number[]
  getFileDirectory?: () => Promise<Record<string, unknown>> | Record<string, unknown>
  fileDirectory?: Record<string, unknown>
  readRasters(options: { window: number[]; interleave: false }): Promise<ArrayLike<ArrayLike<number>>>
}

/** Reads the window of a cd raster over the area and averages it. */
export async function readAreaSeries(image: GeoTiffImageLike, area: Area): Promise<AreaSeries> {
  const [originX, originY] = image.getOrigin()
  const [resX, resY] = image.getResolution()
  const full = { width: image.getWidth(), height: image.getHeight(), originX, originY, resX, resY }
  const directory = image.fileDirectory ?? (await image.getFileDirectory?.()) ?? {}
  const years = bandYears(String(directory.GDAL_METADATA ?? ''), image.getSamplesPerPixel())
  const [x0, y0, x1, y1] = windowFor(areaBounds(area), full)
  if (x1 <= x0 || y1 <= y0) return { years, values: years.map(() => null), cells: 0 }
  const bands = await image.readRasters({ window: [x0, y0, x1, y1], interleave: false })
  return areaMeanSeries(
    {
      width: x1 - x0,
      height: y1 - y0,
      originX: originX + x0 * resX,
      originY: originY + y0 * resY,
      resX,
      resY,
      years,
      band: (b) => bands[b],
    },
    area,
  )
}
