/**
 * A canopy height model as a GeoTIFF GDAL, QGIS and ArcGIS read directly: one Float32 band, 256-cell
 * tiles, NaN for no data, north-up on the grid's own cells and CRS, in the format the person chose
 * (`src/lib/geotiff/tiffFormats.ts`; DEFLATE with the floating-point predictor when none is given,
 * which is what every canopy model was written in before the choice existed).
 *
 * No DOM and no network; the writer is `src/lib/geotiff/writeGeoTiff.ts`.
 */
import { writeGeoTiff, type TiffCodecs, type TiffFormat } from '../geotiff/writeGeoTiff'
import type { ChmGrid } from './tileChm'

export const CHM_DEFAULT_FORMAT: TiffFormat = { codec: 'deflate', predictor: 3 }

export function chmGeoTiff(
  grid: ChmGrid,
  epsg: number,
  description: string,
  format: TiffFormat = CHM_DEFAULT_FORMAT,
  codecs?: TiffCodecs,
): Uint8Array {
  return writeGeoTiff(
    {
      width: grid.width,
      height: grid.height,
      values: grid.values,
      west: grid.west,
      north: grid.north,
      cellX: grid.cellM,
      cellY: grid.cellM,
      epsg,
      nodata: NaN,
      description,
      unit: 'm',
    },
    format,
    undefined,
    codecs,
  )
}
