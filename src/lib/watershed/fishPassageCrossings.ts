/**
 * bcfishpass's crossings at a stream crossing, from bcdatamapper's snapshot of them
 * (`datascrapers/bc/fish-passage-crossings`, served at `/data/fish-passage-crossings/v1/`): per FWA
 * watershed group, every road, rail and trail crossing bcfishpass models or PSCIS assessed, and every
 * dam, with its culvert or open-bottom call and why, its barrier status and its PSCIS status. The
 * call includes the fixes bcfishpass's maintainers made by hand, which the live rules
 * (`crossingStructure.ts`) cannot know. A record of an existing crossing: a planned road's crossing
 * is matched to the nearest one on the same stream, which may be another road's. Pure.
 */
import type { Coordinate } from './surfaceGrid'

export const FISH_PASSAGE_CROSSINGS_FORMAT = 1
/** The largest group file was 1.15 MB (KETL) on 2026-12-17. */
export const MAX_CROSSINGS_FILE_BYTES = 4 * 1024 * 1024
/** How far from the point a recorded crossing on the same stream is matched, m. */
export const CROSSING_MATCH_M = 50

export const FISH_PASSAGE_CROSSINGS_ATTRIBUTION =
  'Contains information from BCFISHPASS, which is made available here under the Open Database License (ODbL). ' +
  'Contains information licensed under the Open Government Licence – British Columbia.'

const FIELDS = [
  'id',
  'lon',
  'lat',
  'crossing_source',
  'crossing_feature_type',
  'crossing_type_code',
  'crossing_subtype_code',
  'modelled_crossing_type_source',
  'barrier_status',
  'pscis_status',
  'blue_line_key',
  'downstream_route_measure',
  'stream_order',
  'gradient',
  'channel_width',
] as const
type Field = (typeof FIELDS)[number]

export interface RecordedCrossing {
  id: string
  coordinate: Coordinate
  /** `MODELLED CROSSINGS`, `PSCIS`, `CABD` (a dam), `USER_CROSSINGS_MISC`. */
  source: string
  /** `ROAD, RESOURCE/OTHER`, `ROAD, DEMOGRAPHIC`, `RAIL`, `TRAIL`, `DAM`, `WEIR`. */
  featureType: string | null
  /** `CBS` closed-bottom (a culvert), `OBS` open-bottom, `OTHER`. */
  type: string | null
  subtype: string | null
  /** Why a modelled crossing is open-bottom, `;`-separated (`FWA_STREAM_ORDER`, `MANUAL FIX` …). */
  openBecause: string[]
  /** `BARRIER`, `POTENTIAL`, `PASSABLE`, `UNKNOWN`. */
  barrier: string | null
  pscisStatus: string | null
  blueLineKey: number
  measureM: number
  streamOrder: number | null
  channelWidthM: number | null
}

export interface CrossingsGroup {
  fields: readonly string[]
  codes: Readonly<Record<string, readonly string[]>>
  rows: readonly (readonly unknown[])[]
}

/** A group file, checked: the fields the reader needs, codes as lists of text, rows as arrays. */
export function parseCrossingsGroup(raw: unknown): CrossingsGroup {
  const r = raw as Partial<CrossingsGroup> | null
  if (!r || !Array.isArray(r.fields) || !Array.isArray(r.rows) || !r.codes || typeof r.codes !== 'object')
    throw Error('The crossings file is not a crossings snapshot.')
  for (const f of FIELDS) if (!r.fields.includes(f)) throw Error(`The crossings file has no ${f}.`)
  for (const [k, v] of Object.entries(r.codes))
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string'))
      throw Error(`The crossings file's ${k} codes are not text.`)
  if (r.rows.some((row) => !Array.isArray(row) || row.length !== r.fields!.length))
    throw Error('A crossings row does not match its fields.')
  return r as CrossingsGroup
}

const finite = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function decode(group: CrossingsGroup, row: readonly unknown[]): RecordedCrossing | null {
  const at = (f: Field) => row[group.fields.indexOf(f)]
  const code = (f: Field) => {
    const v = at(f)
    if (v == null) return null
    const list = group.codes[f]
    return list ? (typeof v === 'number' ? (list[v] ?? null) : null) : typeof v === 'string' ? v : null
  }
  const lon = finite(at('lon')),
    lat = finite(at('lat')),
    blueLineKey = finite(at('blue_line_key')),
    measureM = finite(at('downstream_route_measure'))
  if (lon === null || lat === null || blueLineKey === null || measureM === null) return null
  return {
    id: String(at('id') ?? ''),
    coordinate: [lon, lat],
    source: code('crossing_source') ?? 'unknown',
    featureType: code('crossing_feature_type'),
    type: code('crossing_type_code'),
    subtype: code('crossing_subtype_code'),
    openBecause: (code('modelled_crossing_type_source') ?? '').split(';').filter(Boolean),
    barrier: code('barrier_status'),
    pscisStatus: code('pscis_status'),
    blueLineKey,
    measureM,
    streamOrder: finite(at('stream_order')),
    channelWidthM: finite(at('channel_width')),
  }
}

function distanceM(a: Coordinate, b: Coordinate): number {
  const RAD = Math.PI / 180
  const kx = 6_371_008.8 * RAD * Math.cos(a[1] * RAD),
    ky = 6_371_008.8 * RAD
  return Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * ky)
}

/** The recorded crossing on `blueLineKey` nearest the point, within `CROSSING_MATCH_M`; null when none. */
export function nearestRecordedCrossing(
  group: CrossingsGroup,
  blueLineKey: number,
  point: Coordinate,
): (RecordedCrossing & { distanceM: number }) | null {
  const blue = group.fields.indexOf('blue_line_key')
  let best: (RecordedCrossing & { distanceM: number }) | null = null
  for (const row of group.rows) {
    if (row[blue] !== blueLineKey) continue
    const c = decode(group, row)
    if (!c) continue
    const d = distanceM(point, c.coordinate)
    if (d <= CROSSING_MATCH_M && (!best || d < best.distanceM)) best = { ...c, distanceM: d }
  }
  return best
}

const OPEN_BECAUSE: Record<string, string> = {
  FWA_EDGE_TYPE: 'mapped through a double-line river or a lake',
  FWA_STREAM_ORDER: 'stream order 6 or more',
  TRANSPORT_LINE_STRUCTURE_CODE: 'a road atlas bridge code',
  MOT_ROAD_STRUCTURE_SP: 'a Ministry of Transportation bridge',
  GBA_RAILWAY_STRUCTURE_LINES_SP: 'a railway bridge',
  'MANUAL FIX': 'retyped by hand by bcfishpass’s maintainers',
}

const BARRIER: Record<string, string> = {
  BARRIER: 'a barrier to fish',
  POTENTIAL: 'a potential barrier (not assessed)',
  PASSABLE: 'passable to fish',
  UNKNOWN: 'of unknown passability',
}

/** bcfishpass's `crossing_feature_type`: `DEMOGRAPHIC` roads are the road atlas's public ones. */
const FEATURE_TYPE: Record<string, string> = {
  'ROAD, DEMOGRAPHIC': 'public road',
  'ROAD, RESOURCE/OTHER': 'resource road',
  RAIL: 'railway',
  TRAIL: 'trail',
  DAM: 'dam',
  WEIR: 'weir',
}

/** One sentence for the reviewer: what bcfishpass records at the matched crossing. */
export function recordedCrossingText(c: RecordedCrossing & { distanceM: number }): string {
  const what =
    c.source === 'PSCIS'
      ? `PSCIS crossing ${c.id}${c.pscisStatus ? ` (${c.pscisStatus.toLowerCase()})` : ''}`
      : c.source === 'CABD'
        ? `Dam ${c.id}`
        : `Modelled ${c.featureType ? (FEATURE_TYPE[c.featureType] ?? c.featureType.toLowerCase()) + ' ' : ''}crossing ${c.id}`
  const structure =
    c.type === 'OBS'
      ? `open-bottom${c.subtype ? ` (${c.subtype.toLowerCase()})` : ''}`
      : c.type === 'CBS'
        ? `closed-bottom${c.subtype ? ` (${c.subtype.toLowerCase()})` : ''}`
        : (c.subtype?.toLowerCase() ?? 'other')
  const why = c.openBecause.length ? `, ${c.openBecause.map((k) => OPEN_BECAUSE[k] ?? k).join(', ')}` : ''
  const barrier = c.barrier ? `; ${BARRIER[c.barrier] ?? c.barrier.toLowerCase()}` : ''
  return `${what}, ${Math.round(c.distanceM)} m away: ${structure}${why}${barrier}.`
}
