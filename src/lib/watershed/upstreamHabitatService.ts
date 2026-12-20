/**
 * Reads what is upstream of a point on the Freshwater Atlas from the public FWA API (`fwaApi.ts`, which
 * answers any origin): the point placed on the network (`fwa_indexpoint`), the FWA streams above it
 * (`fwa_upstreamtrace`), bcfishpass's pieces of them with its flags (`bcfishpass.streams_vw`, asked by
 * linear feature in batches) and, when asked, the watershed above it (`fwa_watershedatmeasure`). All
 * of it in the browser; `upstreamHabitat.ts` sums it. `fetch` is passed in: no DOM.
 */
import { readBoundedText } from '@/lib/boundedText'
import { BCFISHPASS_API, FWA_API, fwaApiUrl } from './fwaApi'
import { parseIndexPoint, parseWatershed, type FwaIndexedPoint, type FwaWatershed } from './fwaCrossing'
import {
  HABITAT_SEGMENT_PROPERTIES,
  parseHabitatSegments,
  parseUpstreamTrace,
  summarizeUpstream,
  upstreamPieces,
  type HabitatSegment,
  type TracedStream,
  type UpstreamSummary,
} from './upstreamHabitat'
import type { Coordinate } from './surfaceGrid'

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>

export const UPSTREAM_READ_TIMEOUT_MS = 45_000
/** The trace of a basin of ~2,000 km of stream is ~10 MB with its geometry; past this, pick a point further up. */
export const MAX_TRACE_BYTES = 24 * 1024 * 1024
export const MAX_TRACE_FEATURES = 6_000
/** Linear features per `streams_vw` request: keeps the URL under ~2 kB. */
export const SEGMENT_BATCH = 150
export const SEGMENT_PARALLEL = 4
export const INDEX_TOLERANCE_M = 150

export interface UpstreamRequest {
  point: Coordinate
  /** The stream's blue line, when known; the point is placed on it. */
  blueLineKey?: number | null
  /** The route measure, when known: skips `fwa_indexpoint`. */
  measureM?: number | null
  /** bcfishpass's id of the crossing at the point, which "below barriers" then looks past. */
  crossingId?: string | null
  watershed?: boolean
}

export interface UpstreamResult {
  indexed: FwaIndexedPoint
  trace: TracedStream[]
  pieces: HabitatSegment[]
  summary: UpstreamSummary
  watershed: FwaWatershed | null
  watershedError: string | null
}

const message = (error: unknown, fallback: string) => (error instanceof Error && error.message) || fallback

async function readJson(fetcher: Fetcher, url: string, what: string, maxBytes: number, signal?: AbortSignal) {
  const controller = new AbortController()
  const stop = () => controller.abort()
  signal?.addEventListener('abort', stop, { once: true })
  let expired = false
  const timer = setTimeout(() => {
    expired = true
    controller.abort()
  }, UPSTREAM_READ_TIMEOUT_MS)
  try {
    const response = await fetcher(url, { signal: controller.signal })
    if (!response.ok) throw Error(`${what} answered ${response.status}.`)
    const text = await readBoundedText(response, {
      maxBytes,
      tooLarge: `${what} sent more than ${Math.round(maxBytes / 1024 / 1024)} MB: choose a point further up the network.`,
      signal: controller.signal,
    })
    return JSON.parse(text) as unknown
  } catch (error) {
    throw expired ? Error(`${what} did not answer in ${UPSTREAM_READ_TIMEOUT_MS / 1000} s.`) : error
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}

/** The point on the network: the given measure, or `fwa_indexpoint`'s nearest stream (on the blue line when given). */
export async function placeOnNetwork(request: UpstreamRequest, fetcher: Fetcher, signal?: AbortSignal) {
  if (request.blueLineKey != null && request.measureM != null)
    return { blueLineKey: request.blueLineKey, measureM: request.measureM, distanceM: 0 }
  const [x, y] = request.point
  const url = fwaApiUrl(FWA_API, 'functions/postgisftw.fwa_indexpoint', {
    x: x.toFixed(7),
    y: y.toFixed(7),
    srid: '4326',
    tolerance: String(INDEX_TOLERANCE_M),
    num_features: '5',
  })
  const body = await readJson(fetcher, url, 'The FWA API', 256 * 1024, signal)
  return parseIndexPoint(body, request.blueLineKey)
}

export const upstreamTraceUrl = (at: FwaIndexedPoint) =>
  fwaApiUrl(FWA_API, 'functions/postgisftw.fwa_upstreamtrace', {
    start_blue_line_key: String(at.blueLineKey),
    start_measure: at.measureM.toFixed(1),
    limit: String(MAX_TRACE_FEATURES + 1),
  })

export const habitatSegmentsUrl = (linearFeatureIds: readonly number[]) =>
  fwaApiUrl(BCFISHPASS_API, 'collections/bcfishpass.streams_vw', {
    filter: `linear_feature_id IN (${linearFeatureIds.join(',')})`,
    properties: HABITAT_SEGMENT_PROPERTIES.join(','),
    limit: '10000',
  })

/** bcfishpass's pieces of the traced features, `SEGMENT_PARALLEL` batches at a time. */
export async function readHabitatSegments(trace: readonly TracedStream[], fetcher: Fetcher, signal?: AbortSignal) {
  const ids = [...new Set(trace.map((t) => t.linearFeatureId))]
  const batches: number[][] = []
  for (let i = 0; i < ids.length; i += SEGMENT_BATCH) batches.push(ids.slice(i, i + SEGMENT_BATCH))
  const out: HabitatSegment[][] = new Array(batches.length)
  let next = 0
  const worker = async () => {
    while (next < batches.length) {
      const i = next++
      const body = await readJson(fetcher, habitatSegmentsUrl(batches[i]), 'bcfishpass', 16 * 1024 * 1024, signal)
      out[i] = parseHabitatSegments(body)
    }
  }
  await Promise.all(Array.from({ length: Math.min(SEGMENT_PARALLEL, batches.length) }, worker))
  return out.flat()
}

export async function readUpstream(
  request: UpstreamRequest,
  fetcher: Fetcher,
  signal?: AbortSignal,
): Promise<UpstreamResult> {
  const indexed = await placeOnNetwork(request, fetcher, signal)
  if (!indexed) throw Error(`No Freshwater Atlas stream within ${INDEX_TOLERANCE_M} m of the point.`)
  const watershedRead = request.watershed
    ? readJson(
        fetcher,
        fwaApiUrl(FWA_API, 'functions/postgisftw.fwa_watershedatmeasure', {
          blue_line_key: String(indexed.blueLineKey),
          downstream_route_measure: indexed.measureM.toFixed(1),
        }),
        'The FWA watershed',
        8 * 1024 * 1024,
        signal,
      ).then(parseWatershed)
    : Promise.resolve(null)
  // The watershed's failure is reported beside the network, never in place of it.
  const watershed = watershedRead.then(
    (w) => ({ w, e: null as string | null }),
    (e: unknown) => ({ w: null, e: message(e, 'The FWA watershed could not be read.') }),
  )
  const trace = parseUpstreamTrace(
    await readJson(fetcher, upstreamTraceUrl(indexed), 'The FWA trace', MAX_TRACE_BYTES, signal),
  )
  if (!trace.length) throw Error('The FWA API found no stream upstream of the point.')
  if (trace.length > MAX_TRACE_FEATURES)
    throw Error(`Over ${MAX_TRACE_FEATURES.toLocaleString()} stream features upstream: choose a point further up.`)
  const segments = await readHabitatSegments(trace, fetcher, signal)
  const pieces = upstreamPieces(trace, segments)
  const start =
    trace.find((t) => t.blueLineKey === indexed.blueLineKey && Math.abs(t.measureM - indexed.measureM) < 1) ?? trace[0]
  const summary = summarizeUpstream(pieces, {
    crossingId: request.crossingId ?? null,
    startFeatureId: start.linearFeatureId,
    traceLengthM: trace.reduce((m, t) => m + t.lengthM, 0),
  })
  const shed = await watershed
  return { indexed, trace, pieces, summary, watershed: shed.w, watershedError: shed.e }
}
