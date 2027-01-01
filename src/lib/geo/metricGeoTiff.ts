// SPDX-License-Identifier: Apache-2.0
// Shared with the forestryCastor browser adaptation. See public/data/forestry-castor/NOTICE.
import { writeGeoTiff, type TiffCodecs, type TiffFormat } from '../geotiff/writeGeoTiff'

export interface MetricGrid {
  width: number
  height: number
  originX: number
  originY: number
  cellSize: number
  crs: string
}

/** Keep measured values in Float64. Castor uses -9999 for missing cells and publication surfaces use NaN. */
export function encodeMetricGeoTiff(
  grid: MetricGrid,
  values: readonly (number | null)[],
  description: string,
  noData: number,
  format: TiffFormat = { codec: 'none' },
  codecs?: TiffCodecs,
): ArrayBuffer {
  const { width, height, originX, originY, cellSize } = grid
  const count = width * height
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    count > 2_000_000 ||
    values.length !== count
  )
    throw new Error('GeoTIFF values must match a grid of at most 2,000,000 cells.')
  if (![originX, originY, cellSize].every(Number.isFinite) || cellSize <= 0)
    throw new Error('GeoTIFF export requires a finite origin and a positive cell size.')
  const match = /^EPSG:(\d+)$/i.exec(grid.crs)
  const epsg = match ? Number(match[1]) : 0
  if (!epsg || epsg > 65535 || [4326, 4269, 4267].includes(epsg))
    throw new Error('GeoTIFF export requires a supported projected EPSG code with metre units.')
  const cells = new Float64Array(count)
  for (let index = 0; index < count; index++) {
    const value = values[index]
    if (value !== null && !Number.isFinite(value)) throw new Error('Raster values must be finite or null.')
    cells[index] = value ?? noData
  }
  const bytes = writeGeoTiff(
    {
      width,
      height,
      values: cells,
      west: originX,
      north: originY,
      cellX: cellSize,
      cellY: cellSize,
      epsg,
      nodata: noData,
      // Keep JSON metadata ASCII-safe in the TIFF and recover Unicode when parsed.
      description: description.replace(
        /[^\x20-\x7e]/g,
        (char) => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'),
      ),
    },
    format,
    undefined,
    codecs,
  )
  return bytes.buffer instanceof ArrayBuffer && bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer
    : bytes.slice().buffer
}
