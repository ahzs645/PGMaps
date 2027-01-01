// SPDX-License-Identifier: Apache-2.0
import { encodeMetricGeoTiff } from '../../lib/geo/metricGeoTiff'
import type { CastorGrid } from './types'

export function encodeCastorGeoTiff(
  grid: CastorGrid,
  values: readonly (number | null)[],
  description: string,
): ArrayBuffer {
  return encodeMetricGeoTiff(grid, values, description, 'PGMaps forestryCastor browser')
}
