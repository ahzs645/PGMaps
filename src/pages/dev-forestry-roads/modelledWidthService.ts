/**
 * Reads the FWA stream segments round a point from the public FWA API (pg_featureserv; it answers
 * any origin, so the browser reads it directly) and gives the width estimate for the nearest one
 * (`modelledWidth.ts`). One request of a few kilobytes per point.
 */
import { readBoundedText } from '@/lib/boundedText'
import { FWA_API, FWA_API_CLIENT } from './fwaApi'
import { withTimeout } from './requestTimeout'
import { MAX_SEGMENT_DISTANCE_M, parseFwaWidthSegment, widthEstimateAt, type WidthEstimate } from './modelledWidth'
import type { Coordinate } from './types'

export const FWA_API_STREAMS = `${FWA_API}/collections/whse_basemapping.fwa_streams_vw/items.json`
const PROPERTIES =
  'linear_feature_id,blue_line_key,stream_order,gradient,upstream_area_ha,map_upstream,channel_width,channel_width_source'
export const MAX_WIDTH_RESPONSE_BYTES = 512 * 1024
export const WIDTH_QUERY_TIMEOUT_MS = 20_000

/** The query for the segments within `MAX_SEGMENT_DISTANCE_M` of a point, on one blue line when given. */
export function buildFwaWidthQuery(point: Coordinate, blueLineKey?: number | null): string {
  const [lon, lat] = point
  if (!(Math.abs(lon) <= 180 && Math.abs(lat) <= 90)) throw Error('The point is not a longitude and latitude.')
  const dLat = MAX_SEGMENT_DISTANCE_M / 110_574,
    dLon = MAX_SEGMENT_DISTANCE_M / (111_320 * Math.cos((lat * Math.PI) / 180))
  const params = new URLSearchParams({
    bbox: [lon - dLon, lat - dLat, lon + dLon, lat + dLat].map((v) => v.toFixed(7)).join(','),
    properties: PROPERTIES,
    limit: '100',
    client: FWA_API_CLIENT,
  })
  if (blueLineKey != null) {
    if (!Number.isSafeInteger(blueLineKey)) throw Error('The blue line key is not a whole number.')
    params.set('blue_line_key', String(blueLineKey))
  }
  return `${FWA_API_STREAMS}?${params}`
}

/** The width estimate at a point, or null where no FWA stream is within reach. Throws when the read fails. */
export async function fetchWidthEstimate(
  point: Coordinate,
  options: { blueLineKey?: number | null; signal?: AbortSignal; fetcher?: typeof fetch } = {},
): Promise<WidthEstimate | null> {
  const { blueLineKey, fetcher = fetch } = options
  const text = await withTimeout(
    async (signal) => {
      const response = await fetcher(buildFwaWidthQuery(point, blueLineKey), { signal })
      if (!response.ok) throw Error(`The FWA API answered ${response.status}.`)
      return readBoundedText(response, {
        maxBytes: MAX_WIDTH_RESPONSE_BYTES,
        tooLarge: 'The FWA API sent more than a point’s streams.',
        signal,
      })
    },
    options.signal,
    WIDTH_QUERY_TIMEOUT_MS,
    `The FWA API did not answer in ${WIDTH_QUERY_TIMEOUT_MS / 1000} s.`,
  )
  const body = JSON.parse(text) as { features?: unknown }
  if (!Array.isArray(body.features)) throw Error('The FWA API returned no feature list.')
  const segments = body.features.map(parseFwaWidthSegment).filter((s) => s !== null)
  return widthEstimateAt(point, segments, blueLineKey)
}
