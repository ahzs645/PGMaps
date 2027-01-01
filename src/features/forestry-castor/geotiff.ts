// SPDX-License-Identifier: Apache-2.0
import { encodeMetricGeoTiff } from '@/lib/geo/metricGeoTiff'
import type { TiffCodecs, TiffFormat } from '@/lib/geotiff/writeGeoTiff'
import type { CastorGrid } from './types'

/** One north-up Float64 band in the selected format, with Castor's -9999 no-data value. */
export function encodeCastorGeoTiff(
  grid: CastorGrid,
  values: readonly (number | null)[],
  description: string,
  format: TiffFormat = { codec: 'none' },
  codecs?: TiffCodecs,
): Uint8Array {
  return new Uint8Array(encodeMetricGeoTiff(grid, values, description, -9999, format, codecs))
}
