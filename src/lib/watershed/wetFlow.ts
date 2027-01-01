/**
 * Modelled long-term monthly streamflow for one Freshwater Atlas segment, read in the browser from
 * the per-segment discharge New Graph Environment publishes with its R package wet
 * (https://github.com/NewGraphEnvironment/wet, MIT; `discharge/fwa/v1/segment_monthly` on the public
 * `fresh-bc` S3 bucket, which answers any origin and byte ranges). Two sources per segment, both
 * 1981–2010 means: PCIC's routed VIC-GL flow (`pcic_routed`) and wet's open water balance
 * (`wet_balance`); `pick` marks wet's default for the segment (`wet_source_pick()`). This reads what
 * wet publishes; it computes no flow itself. Not ported code: the reading follows the layout wet's
 * `research/discharge_publish.md` documents (Hive keys, one part per FWA drainage, rows sorted by
 * watershed group). Model output, never a measurement and never a design flood: see `WET_CAVEATS`.
 * Pure: the network and decompression are passed in.
 */
import { openParquet, findRows, readRows, rowGroupsHolding, type ReadRange } from '@/lib/parquet/parquetRanges'
import type { Decompress } from '@/lib/parquet/parquetPages'
import { FWA_API, fwaApiUrl } from './fwaApi'

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>

export const WET_BASE = 'https://fresh-bc.s3.us-west-2.amazonaws.com/discharge/fwa/v1'
export const WET_MANIFEST_URL = `${WET_BASE}/manifest.json`
export const WET_MONTHLY_DATASET = 'discharge/fwa/v1/segment_monthly'
export const WET_SOURCES = ['pcic_routed', 'wet_balance'] as const
export type WetSource = (typeof WET_SOURCES)[number]
export const WET_SOURCE_LABEL: Record<WetSource, string> = {
  pcic_routed: 'PCIC routed (VIC-GL)',
  wet_balance: 'wet water balance',
}
/** A source's name as a column of the narrow flow table; `WET_SOURCE_LABEL` names it in full beneath. */
export const WET_SOURCE_SHORT: Record<WetSource, string> = {
  pcic_routed: 'Routed',
  wet_balance: 'Balance',
}
/** What wet's own gauge comparison says about each source at small basins (`research/monthly_error.md`, 2026-12-15). */
export const WET_CAVEATS = [
  'Long-term monthly means for 1981–2010 from models, not gauged flow and not a design flood: size a culvert from a peak-flow method.',
  'Under 100 km² wet scores its water balance at a median of +14 to +33 % high by season, and PCIC routed flow at a monthly NSE of 0.44.',
] as const

export interface WetPart {
  key: string
  source: WetSource
  /** The FWA drainage code the part holds (the first field of `fwa_watershed_code`). */
  code: string
  drainage: string
  bytes: number
}

export interface WetManifest {
  built: string | null
  parts: WetPart[]
  citations: Partial<Record<WetSource, string>>
}

export interface WetSegment {
  linearFeatureId: number
  watershedGroup: string
  /** The FWA drainage code: the first field of the segment's watershed code. */
  drainageCode: string
}

export interface WetSourceFlow {
  source: WetSource
  /** Mean flow, m³/s, by month: index 0 is the year, 1–12 January to December; null where the source has none. */
  q: (number | null)[]
  /** wet's default source for this segment. */
  pick: boolean
}

export interface WetSegmentFlow {
  segment: WetSegment
  flows: WetSourceFlow[]
  /** Sources with no part for the segment's drainage, or no rows for the segment. */
  missing: WetSource[]
  built: string | null
  bytesRead: number
}

const isSource = (s: unknown): s is WetSource => WET_SOURCES.includes(s as WetSource)

/** The monthly historical parts and the sources' citations from wet's manifest. */
export function parseWetManifest(body: unknown): WetManifest {
  const m = body as {
    built?: unknown
    parts?: unknown
    sources?: { source?: unknown; citation?: unknown }[]
  } | null
  if (!m || !Array.isArray(m.parts)) throw Error('wet’s manifest has no parts.')
  const parts = (m.parts as Record<string, unknown>[]).flatMap((p): WetPart[] =>
    p.dataset === WET_MONTHLY_DATASET &&
    p.scenario === 'historical' &&
    isSource(p.source) &&
    typeof p.key === 'string' &&
    typeof p.bytes === 'number'
      ? [
          {
            key: p.key,
            source: p.source,
            code: String(p.code ?? ''),
            drainage: typeof p.drainage === 'string' ? p.drainage : '',
            bytes: p.bytes,
          },
        ]
      : [],
  )
  const citations: WetManifest['citations'] = {}
  for (const s of m.sources ?? [])
    if (isSource(s.source) && typeof s.citation === 'string') citations[s.source] = s.citation
  return { built: typeof m.built === 'string' ? m.built : null, parts, citations }
}

/** The FWA drainage code of a watershed code (`400-431358-000000-…` or `400.431358` → `400`). */
export const drainageCode = (watershedCode: string) => watershedCode.split(/[-.]/)[0] ?? ''

/** The FWA API's stream segment at a blue line and route measure. */
export function segmentAtUrl(blueLineKey: number, measureM: number): string {
  const m = measureM.toFixed(3)
  return fwaApiUrl(FWA_API, 'collections/whse_basemapping.fwa_stream_networks_sp', {
    filter: `blue_line_key=${blueLineKey} AND downstream_route_measure<=${m} AND upstream_route_measure>${m}`,
    properties: 'linear_feature_id,watershed_group_code,fwa_watershed_code',
    limit: '1',
  })
}

export function parseSegment(body: unknown): WetSegment | null {
  const features = (body as { features?: { properties?: Record<string, unknown> }[] } | null)?.features
  if (!Array.isArray(features)) throw Error('The FWA API returned no feature list.')
  const p = features[0]?.properties
  if (!p) return null
  const id = p.linear_feature_id,
    group = p.watershed_group_code,
    code = p.fwa_watershed_code
  if (typeof id !== 'number' || typeof group !== 'string' || typeof code !== 'string')
    throw Error('The FWA segment came back without its identifiers.')
  return { linearFeatureId: id, watershedGroup: group, drainageCode: drainageCode(code) }
}

/** A byte-range reader over `fetch`, counting what it reads. */
export function rangeReader(fetcher: Fetcher, url: string, signal?: AbortSignal) {
  const counter = { bytes: 0 }
  const read: ReadRange = async (start, end) => {
    const response = await fetcher(url, { headers: { Range: `bytes=${start}-${end - 1}` }, signal })
    if (response.status !== 206 && response.status !== 200) throw Error(`wet’s data answered ${response.status}.`)
    let bytes = new Uint8Array(await response.arrayBuffer())
    // A server that ignores Range sends the whole file.
    if (response.status === 200 && bytes.length > end - start) bytes = bytes.slice(start, end)
    if (bytes.length !== end - start) throw Error('wet’s data sent a different number of bytes than asked.')
    counter.bytes += bytes.length
    return bytes
  }
  return { read, counter }
}

/** One source's 13 values (year, then months) for a segment from its part; null when the segment has no rows. */
export async function readPartFlow(
  size: number,
  read: ReadRange,
  decompress: Decompress,
  segment: WetSegment,
  source: WetSource,
): Promise<WetSourceFlow | null> {
  const file = await openParquet(size, read, decompress)
  for (const group of rowGroupsHolding(file.meta, 'watershed_group_code', segment.watershedGroup)) {
    const rows = await findRows(file, group, 'linear_feature_id', segment.linearFeatureId)
    if (!rows.length) continue
    const [months, q, pick] = await Promise.all(['month', 'q_m3s', 'pick'].map((c) => readRows(file, group, c, rows)))
    const out: (number | null)[] = Array(13).fill(null)
    months.forEach((m, i) => {
      const v = q[i]
      if (typeof m === 'number' && m >= 0 && m <= 12 && typeof v === 'number' && Number.isFinite(v)) out[m] = v
    })
    return { source, q: out, pick: pick.some((p) => p === true) }
  }
  return null
}

/** Both sources' monthly flow for a segment, each read from its drainage's part. */
export async function readWetSegmentFlow(
  manifest: WetManifest,
  segment: WetSegment,
  fetcher: Fetcher,
  decompress: Decompress,
  signal?: AbortSignal,
): Promise<WetSegmentFlow> {
  let bytesRead = 0
  const results = await Promise.all(
    WET_SOURCES.map(async (source) => {
      const part = manifest.parts.find((p) => p.source === source && p.code === segment.drainageCode)
      if (!part) return null
      const { read, counter } = rangeReader(fetcher, `${WET_BASE}/${part.key}`, signal)
      try {
        return await readPartFlow(part.bytes, read, decompress, segment, source)
      } finally {
        bytesRead += counter.bytes
      }
    }),
  )
  const flows = results.filter((r): r is WetSourceFlow => r !== null)
  return {
    segment,
    flows,
    missing: WET_SOURCES.filter((s) => !flows.some((f) => f.source === s)),
    built: manifest.built,
    bytesRead,
  }
}

export interface WetFlowSummary {
  source: WetSource
  /** Mean annual discharge (month 0), m³/s. */
  meanAnnual: number | null
  highMonth: number | null
  high: number | null
  lowMonth: number | null
  low: number | null
}

/** Mean annual flow and the highest and lowest monthly means of one source. */
export function summariseFlow(flow: WetSourceFlow): WetFlowSummary {
  let highMonth: number | null = null,
    lowMonth: number | null = null
  for (let m = 1; m <= 12; m++) {
    const v = flow.q[m]
    if (v == null) continue
    if (highMonth === null || v > flow.q[highMonth]!) highMonth = m
    if (lowMonth === null || v < flow.q[lowMonth]!) lowMonth = m
  }
  return {
    source: flow.source,
    meanAnnual: flow.q[0],
    highMonth,
    high: highMonth === null ? null : flow.q[highMonth],
    lowMonth,
    low: lowMonth === null ? null : flow.q[lowMonth],
  }
}

/** A flow to three significant figures, in L/s under 1 m³/s. */
export function flowText(q: number | null): string {
  if (q === null) return '—'
  if (q < 1) return `${Number((q * 1000).toPrecision(3))} L/s`
  return `${Number(q.toPrecision(3))} m³/s`
}

export type FlowTableUnit = 'L/s' | 'm³/s'

/**
 * One unit for a table of flows: L/s, as `flowText` gives a small stream, unless the largest flow
 * reaches 10 m³/s (five figures in L/s), where m³/s keeps a river's numbers as short as its summary's.
 */
export function flowTableUnit(flows: readonly WetSourceFlow[]): FlowTableUnit {
  const largest = Math.max(0, ...flows.flatMap((f) => f.q.filter((v): v is number => v !== null)))
  return largest < 10 ? 'L/s' : 'm³/s'
}

/** A flow in a table's unit, to three significant figures, without the unit. */
export function flowInUnit(q: number | null, unit: FlowTableUnit): string {
  if (q === null) return '—'
  return String(Number((unit === 'L/s' ? q * 1000 : q).toPrecision(3)))
}

/** A point on the FWA network: a blue line and a route measure, m. */
export interface WetFlowRequest {
  blueLineKey: number
  measureM: number
}

async function json(fetcher: Fetcher, url: string, what: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetcher(url, { signal })
  if (!response.ok) throw Error(`${what} answered ${response.status}.`)
  return response.json()
}

/** wet's manifest, read once per session (again after a failure). */
let manifestRead: Promise<WetManifest> | null = null
export function readWetManifest(fetcher: Fetcher): Promise<WetManifest> {
  manifestRead ??= json(fetcher, WET_MANIFEST_URL, 'wet’s manifest')
    .then(parseWetManifest)
    .catch((error: unknown) => {
      manifestRead = null
      throw error
    })
  return manifestRead
}

/** The segment at a point on the network, then both sources' monthly flow on it. */
export async function readWetFlowAt(
  at: WetFlowRequest,
  fetcher: Fetcher,
  decompress: Decompress,
  signal?: AbortSignal,
): Promise<WetSegmentFlow> {
  const [segmentBody, manifest] = await Promise.all([
    json(fetcher, segmentAtUrl(at.blueLineKey, at.measureM), 'The FWA stream segment', signal),
    readWetManifest(fetcher),
  ])
  const segment = parseSegment(segmentBody)
  if (!segment) throw Error('No FWA stream segment at this point of the blue line.')
  return readWetSegmentFlow(manifest, segment, fetcher, decompress, signal)
}
