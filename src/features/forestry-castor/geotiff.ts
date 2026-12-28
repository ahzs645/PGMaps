// SPDX-License-Identifier: Apache-2.0
import type { CastorGrid } from './types'

import { writeGeoTiff, type TiffCodecs, type TiffFormat } from '@/lib/geotiff/writeGeoTiff'

const NO_DATA = -9999
/**
 * One north-up Float64 band, -9999 for no data, in the format chosen (`src/lib/geotiff/tiffFormats.ts`;
 * uncompressed when none is given), written by `src/lib/geotiff/writeGeoTiff.ts`.
 */
export function encodeCastorGeoTiff(
  grid: CastorGrid,
  values: readonly (number | null)[],
  description: string,
  format: TiffFormat = { codec: 'none' },
  codecs?: TiffCodecs,
): Uint8Array {
  const count = grid.width * grid.height
  if (!Number.isInteger(count) || count < 1 || count > 2_000_000 || values.length !== count)
    throw new Error('GeoTIFF values must match a grid of at most 2,000,000 cells.')
  const match = /^EPSG:(\d+)$/i.exec(grid.crs)
  const epsg = match ? Number(match[1]) : 0
  if (!epsg || epsg > 65535 || [4326, 4269, 4267].includes(epsg))
    throw new Error('GeoTIFF export requires a supported projected EPSG code with metre units.')
  const cells = new Float64Array(count)
  values.forEach((value, index) => {
    if (value !== null && !Number.isFinite(value)) throw new Error('Raster values must be finite or null.')
    cells[index] = value ?? NO_DATA
  })
  return writeGeoTiff(
    {
      width: grid.width,
      height: grid.height,
      values: cells,
      west: grid.originX,
      north: grid.originY,
      cellX: grid.cellSize,
      cellY: grid.cellSize,
      epsg,
      nodata: NO_DATA,
      // JSON stays ASCII TIFF metadata while keeping any Unicode on parse.
      description: description.replace(
        /[^\x20-\x7e]/g,
        (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
      ),
    },
    format,
    undefined,
    codecs,
  )
}
