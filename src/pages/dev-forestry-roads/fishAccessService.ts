/**
 * Reads fish access at a crossing (`fishAccess.ts`): bcfishpass's streams round the point from the
 * public FWA API (pg_featureserv, which answers any origin), and the modelled width beside it
 * (`modelledWidthService.ts`). When bcfishpass does not answer, the provincial model's compact copy
 * on the data site answers for salmon and steelhead, read by watershed group, blue line and measure.
 * A few kilobytes per crossing live; a group file is up to ~0.6 MB, read once a session.
 */
import { readBoundedText } from '@/lib/boundedText'
import {
  BCFISHPASS_PROPERTIES,
  FISH_ACCESS_NEAR_M,
  MAX_GROUP_FILE_BYTES,
  nearestBcfishpassReading,
  parseBcfishpassSegment,
  parseFishAccessGroup,
  provincialReading,
  type FishAccessGroup,
  type FishAccessReading,
} from './fishAccess'
import { BCFISHPASS_API, FWA_API_CLIENT } from './fwaApi'
import { fetchWidthEstimate } from './modelledWidthService'
import { withTimeout } from './requestTimeout'
import type { WidthEstimate } from './modelledWidth'
import type { Coordinate } from './types'

export const BCFISHPASS_STREAMS = `${BCFISHPASS_API}/collections/bcfishpass.streams_vw/items.json`
export const MAX_FISH_RESPONSE_BYTES = 512 * 1024
export const FISH_QUERY_TIMEOUT_MS = 20_000

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>

export interface FishAccessRequest {
  point: Coordinate
  blueLineKey: number | null
  /** What the provincial copy needs, or null when the stream does not carry its group and measure. */
  fallback: { url: string; watershedGroup: string; measureM: number } | null
}

export interface FishAccessResult {
  /** The reading, or null when nothing within reach answered. */
  reading: FishAccessReading | null
  /** Why bcfishpass did not answer, when it did not; the reading is then the provincial copy's. */
  liveError: string | null
  /** Why the provincial copy could not be read either, when it was tried. */
  fallbackError: string | null
  width: WidthEstimate | null
  widthError: string | null
}

/** The query for bcfishpass's segments within `FISH_ACCESS_NEAR_M` of a point, on one blue line when given. */
export function buildBcfishpassQuery(point: Coordinate, blueLineKey?: number | null): string {
  const [lon, lat] = point
  if (!(Math.abs(lon) <= 180 && Math.abs(lat) <= 90)) throw Error('The point is not a longitude and latitude.')
  const dLat = FISH_ACCESS_NEAR_M / 110_574,
    dLon = FISH_ACCESS_NEAR_M / (111_320 * Math.cos((lat * Math.PI) / 180))
  const params = new URLSearchParams({
    bbox: [lon - dLon, lat - dLat, lon + dLon, lat + dLat].map((v) => v.toFixed(7)).join(','),
    properties: BCFISHPASS_PROPERTIES.join(','),
    limit: '100',
    client: FWA_API_CLIENT,
  })
  if (blueLineKey != null) {
    if (!Number.isSafeInteger(blueLineKey)) throw Error('The blue line key is not a whole number.')
    params.set('blue_line_key', String(blueLineKey))
  }
  return `${BCFISHPASS_STREAMS}?${params}`
}

const message = (error: unknown, fallback: string) => (error instanceof Error && error.message) || fallback

/** bcfishpass's reading at a point, or null where no segment is within reach. Throws when the read fails. */
export async function fetchBcfishpassReading(
  point: Coordinate,
  options: { blueLineKey?: number | null; signal?: AbortSignal; fetcher?: Fetcher } = {},
): Promise<FishAccessReading | null> {
  const { blueLineKey, fetcher = fetch } = options
  const text = await withTimeout(
    async (signal) => {
      const response = await fetcher(buildBcfishpassQuery(point, blueLineKey), { signal })
      if (!response.ok) throw Error(`bcfishpass answered ${response.status}.`)
      return readBoundedText(response, {
        maxBytes: MAX_FISH_RESPONSE_BYTES,
        tooLarge: 'bcfishpass sent more than a point’s streams.',
        signal,
      })
    },
    options.signal,
    FISH_QUERY_TIMEOUT_MS,
    `bcfishpass did not answer in ${FISH_QUERY_TIMEOUT_MS / 1000} s.`,
  )
  const body = JSON.parse(text) as { features?: unknown }
  if (!Array.isArray(body.features)) throw Error('bcfishpass returned no feature list.')
  const segments = body.features.map(parseBcfishpassSegment).filter((s) => s !== null)
  return nearestBcfishpassReading(point, segments, blueLineKey)
}

const groups = new Map<string, Promise<FishAccessGroup>>()

/** A group file of the provincial copy, read once a session (a failed read is tried again next time). */
export function readFishAccessGroup(url: string, fetcher: Fetcher = fetch, signal?: AbortSignal) {
  let group = groups.get(url)
  if (!group) {
    group = withTimeout(
      async (s) => {
        const response = await fetcher(url, { signal: s })
        if (response.status === 404) throw Error('The provincial copy has no file for this watershed group.')
        if (!response.ok || (response.headers.get('content-type') ?? '').includes('text/html'))
          throw Error(`The provincial copy answered ${response.status}.`)
        const text = await readBoundedText(response, {
          maxBytes: MAX_GROUP_FILE_BYTES,
          tooLarge: 'The provincial copy sent more than one watershed group.',
          signal: s,
        })
        return parseFishAccessGroup(JSON.parse(text))
      },
      signal,
      FISH_QUERY_TIMEOUT_MS,
      `The provincial copy did not answer in ${FISH_QUERY_TIMEOUT_MS / 1000} s.`,
    )
    groups.set(url, group)
    group.catch(() => groups.delete(url))
  }
  return group
}

/** Fish access and the modelled width at a crossing, each saying why it is missing when it is. */
export async function readFishAccess(
  request: FishAccessRequest,
  fetcher: Fetcher = fetch,
  signal?: AbortSignal,
): Promise<FishAccessResult> {
  const { point, blueLineKey, fallback } = request
  const [live, width] = await Promise.allSettled([
    fetchBcfishpassReading(point, { blueLineKey, signal, fetcher }),
    fetchWidthEstimate(point, { blueLineKey, signal, fetcher: fetcher as typeof fetch }),
  ])
  signal?.throwIfAborted()
  const result: FishAccessResult = {
    reading: null,
    liveError: null,
    fallbackError: null,
    width: width.status === 'fulfilled' ? width.value : null,
    widthError: width.status === 'rejected' ? message(width.reason, 'The FWA API did not answer.') : null,
  }
  if (live.status === 'fulfilled') return { ...result, reading: live.value }
  result.liveError = message(live.reason, 'bcfishpass did not answer.')
  if (!fallback) return result
  try {
    const group = await readFishAccessGroup(fallback.url, fetcher, signal)
    result.reading = provincialReading(group, fallback.watershedGroup, blueLineKey ?? 0, fallback.measureM)
  } catch (error) {
    signal?.throwIfAborted()
    result.fallbackError = message(error, 'The provincial copy could not be read.')
  }
  return result
}
