/**
 * What bcfishpass says about fish access at a crossing, from one of two readings:
 *
 * - **bcfishpass live** (`bcfishpass.streams_vw` on the public FWA API): access for each species
 *   group it models, the human-made barriers, dams and remediated crossings downstream, the species
 *   observed upstream and downstream, and the modelled channel width.
 * - **the provincial model**, published compactly on the data site (`fish-access/v1/`, built by
 *   bcdatamapper's `datascrapers/bc/fish-access`): salmon and steelhead only, keyed by blue line and
 *   route measure, read when the live service does not answer.
 *
 * Context only: this never says a stream is or is not fish-bearing. Fish are presumed in a stream
 * under 20 % gradient until shown otherwise (FPPR), the models cover anadromous and a few resident
 * species, and resident trout live above many of their natural barriers. Nothing here writes a class,
 * a fish status or `reviewedClass`. Pure: no DOM and no network.
 */
import { distanceToLineM } from './distanceToLine'
import type { Coordinate } from './surfaceGrid'

export const FISH_ACCESS_NEAR_M = 60

export const BCFISHPASS_ATTRIBUTION =
  'Contains information from BCFISHPASS, which is made available here under the Open Database License (ODbL).'
export const PROVINCIAL_ACCESS_ATTRIBUTION =
  'Freshwater Fish Habitat Accessibility MODEL – Pacific Salmon and Steelhead. Contains information licensed under the Open Government Licence – British Columbia.'

export type FishAccess = 'not-modelled' | 'barrier-downstream' | 'accessible' | 'observed'

export const FISH_ACCESS_LABELS: Record<FishAccess, string> = {
  'not-modelled': 'not modelled',
  'barrier-downstream': 'natural barrier downstream',
  accessible: 'modelled accessible',
  observed: 'observed upstream or here',
}

/** bcfishpass's species groups, in the order shown. */
export const FISH_GROUPS = [
  { key: 'salmon', label: 'Salmon (any)' },
  { key: 'ch', label: 'Chinook' },
  { key: 'co', label: 'Coho' },
  { key: 'sk', label: 'Sockeye' },
  { key: 'cm', label: 'Chum' },
  { key: 'pk', label: 'Pink' },
  { key: 'st', label: 'Steelhead' },
  { key: 'bt', label: 'Bull trout' },
  { key: 'wct', label: 'Westslope cutthroat' },
] as const

export type FishGroup = (typeof FISH_GROUPS)[number]['key']

export interface FishAccessReading {
  source: 'bcfishpass' | 'provincial-model'
  /** Every group the reading has, in `FISH_GROUPS` order; the provincial model has salmon and steelhead. */
  groups: { key: FishGroup; label: string; access: FishAccess }[]
  /** Human-made barriers downstream (modelled or assessed crossings, dams); null when the reading only flags them. */
  humanBarriersDownstream: number | null
  humanBarrierDownstream: boolean
  damDownstream: boolean
  hydroDamDownstream: boolean
  remediatedDownstream: boolean
  /** Species codes observed upstream of the point and in the network downstream (bcfishpass only). */
  observedUpstream: string[] | null
  speciesDownstream: string[] | null
  /** Modelled channel width on the segment (bcfishpass only), m. */
  channelWidthM: number | null
  gradient: number | null
  blueLineKey: number
  /** Route measure of the point (provincial model) or of the segment's downstream end (bcfishpass), m. */
  measureM: number
  /** Metres from the point to the nearest change in the provincial model along the line, or null. */
  changeWithinM: number | null
  /** Metres from the point to the bcfishpass segment read; 0 for the provincial model (read by measure). */
  distanceM: number
  watershedGroup: string
}

// bcfishpass.streams_vw ------------------------------------------------------------------------

/** The properties read per segment; nothing else is asked for. */
export const BCFISHPASS_PROPERTIES = [
  'linear_feature_id',
  'blue_line_key',
  'downstream_route_measure',
  'watershed_group_code',
  'gradient',
  'channel_width',
  ...FISH_GROUPS.map((g) => `access_${g.key}`),
  'barriers_anthropogenic_dnstr',
  'dam_dnstr_ind',
  'dam_hydro_dnstr_ind',
  'remediated_dnstr_ind',
  'obsrvtn_species_codes_upstr',
  'species_codes_dnstr',
] as const

/** bcfishpass's access codes: -9 not modelled, 0 natural barrier downstream, 1 modelled, 2 observed. */
function liveAccess(value: unknown): FishAccess {
  if (value === 2) return 'observed'
  if (value === 1) return 'accessible'
  if (value === 0) return 'barrier-downstream'
  return 'not-modelled'
}

const finite = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

function codes(value: unknown): string[] {
  if (typeof value !== 'string') return []
  return [
    ...new Set(
      value
        .split(';')
        .map((c) => c.trim())
        .filter((c) => /^[A-Z]{1,6}$/.test(c)),
    ),
  ].sort()
}

function idCount(value: unknown): number {
  return typeof value === 'string' ? value.split(';').filter((id) => id.trim()).length : 0
}

function lineOf(geometry: unknown): Coordinate[] | null {
  const g = geometry as { type?: unknown; coordinates?: unknown } | null
  const point = (p: unknown): Coordinate | null =>
    Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [p[0] as number, p[1] as number] : null
  const line = (l: unknown) => (Array.isArray(l) ? l.map(point) : [null])
  if (g?.type === 'LineString') {
    const l = line(g.coordinates)
    return l.length >= 2 && l.every((p) => p) ? (l as Coordinate[]) : null
  }
  if (g?.type === 'MultiLineString' && Array.isArray(g.coordinates)) {
    const l = g.coordinates.flatMap(line)
    return l.length >= 2 && l.every((p) => p) ? (l as Coordinate[]) : null
  }
  return null
}

export interface BcfishpassSegment {
  reading: Omit<FishAccessReading, 'distanceM' | 'changeWithinM'>
  line: Coordinate[]
}

/** One `bcfishpass.streams_vw` feature, or null when it lacks a line, a blue line or a measure. */
export function parseBcfishpassSegment(feature: unknown): BcfishpassSegment | null {
  const f = feature as { properties?: Record<string, unknown>; geometry?: unknown } | null
  const p = f?.properties
  const line = lineOf(f?.geometry)
  const blueLineKey = finite(p?.blue_line_key)
  const measureM = finite(p?.downstream_route_measure)
  if (!p || !line || blueLineKey === null || !Number.isSafeInteger(blueLineKey) || measureM === null) return null
  const barriers = idCount(p.barriers_anthropogenic_dnstr)
  const width = finite(p.channel_width)
  return {
    line,
    reading: {
      source: 'bcfishpass',
      groups: FISH_GROUPS.map((g) => ({ key: g.key, label: g.label, access: liveAccess(p[`access_${g.key}`]) })),
      humanBarriersDownstream: barriers,
      humanBarrierDownstream: barriers > 0,
      damDownstream: p.dam_dnstr_ind === true,
      hydroDamDownstream: p.dam_hydro_dnstr_ind === true,
      remediatedDownstream: p.remediated_dnstr_ind === true,
      observedUpstream: codes(p.obsrvtn_species_codes_upstr),
      speciesDownstream: codes(p.species_codes_dnstr),
      channelWidthM: width !== null && width > 0 ? width : null,
      gradient: finite(p.gradient),
      blueLineKey,
      measureM,
      watershedGroup: typeof p.watershed_group_code === 'string' ? p.watershed_group_code : '',
    },
  }
}

/** The reading of the segment nearest `point` (on `blueLineKey` when given), or null with none within reach. */
export function nearestBcfishpassReading(
  point: Coordinate,
  segments: readonly BcfishpassSegment[],
  blueLineKey?: number | null,
): FishAccessReading | null {
  let best: FishAccessReading | null = null
  for (const s of segments) {
    if (blueLineKey != null && s.reading.blueLineKey !== blueLineKey) continue
    const distanceM = distanceToLineM(point, s.line)
    if (distanceM > FISH_ACCESS_NEAR_M || (best && best.distanceM <= distanceM)) continue
    best = { ...s.reading, distanceM, changeWithinM: null }
  }
  return best
}

// The provincial model, compact -----------------------------------------------------------------

export const FISH_ACCESS_FORMAT = 1
/** The largest group file is ~0.6 MB; anything far past that is not one. */
export const MAX_GROUP_FILE_BYTES = 4 * 1024 * 1024

/** A group file: each blue line's breakpoints, `[measure, code, measure, code, ...]`, measures rising. */
export type FishAccessGroup = ReadonlyMap<number, readonly number[]>

export function parseFishAccessGroup(raw: unknown): FishAccessGroup {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('The fish-access file is not an object.')
  const lines = new Map<number, number[]>()
  for (const [key, runs] of Object.entries(raw)) {
    const blueLineKey = Number(key)
    if (!Number.isSafeInteger(blueLineKey) || blueLineKey <= 0) throw Error(`Bad blue line key ${key}.`)
    if (!Array.isArray(runs) || !runs.length || runs.length % 2) throw Error(`Bad breakpoints on ${key}.`)
    for (let i = 0; i < runs.length; i += 2) {
      const [m, code] = [runs[i], runs[i + 1]]
      if (!Number.isFinite(m) || (i && m <= runs[i - 2]) || !Number.isInteger(code) || code < 0 || code > 255)
        throw Error(`Bad breakpoint on ${key}.`)
    }
    lines.set(blueLineKey, runs as number[])
  }
  return lines
}

const PROVINCIAL_ACCESS: FishAccess[] = ['not-modelled', 'barrier-downstream', 'accessible', 'observed']

/** Decodes one code: salmon (bits 0-1), steelhead (2-3), then the downstream flags. */
export function decodeAccessCode(code: number) {
  return {
    salmon: PROVINCIAL_ACCESS[code & 3],
    steelhead: PROVINCIAL_ACCESS[(code >> 2) & 3],
    humanBarrierDownstream: !!(code & 16),
    damDownstream: !!(code & 32),
    hydroDamDownstream: !!(code & 64),
    remediatedDownstream: !!(code & 128),
  }
}

/**
 * The provincial model at a measure on a blue line, or null when the line is not in the group (not
 * modelled) or the measure is below its first breakpoint (the line's lower part is in another group).
 */
export function provincialReading(
  group: FishAccessGroup,
  watershedGroup: string,
  blueLineKey: number,
  measureM: number,
): FishAccessReading | null {
  const runs = group.get(blueLineKey)
  if (!runs || measureM < runs[0] - 0.5) return null
  let i = 0
  while (i + 2 < runs.length && runs[i + 2] <= measureM) i += 2
  const d = decodeAccessCode(runs[i + 1])
  let changeWithinM: number | null = null
  for (let j = 2; j < runs.length; j += 2) {
    const gap = Math.abs(runs[j] - measureM)
    if (changeWithinM === null || gap < changeWithinM) changeWithinM = gap
  }
  return {
    source: 'provincial-model',
    groups: [
      { key: 'salmon', label: 'Salmon (any)', access: d.salmon },
      { key: 'st', label: 'Steelhead', access: d.steelhead },
    ],
    humanBarriersDownstream: null,
    humanBarrierDownstream: d.humanBarrierDownstream,
    damDownstream: d.damDownstream,
    hydroDamDownstream: d.hydroDamDownstream,
    remediatedDownstream: d.remediatedDownstream,
    observedUpstream: null,
    speciesDownstream: null,
    channelWidthM: null,
    gradient: null,
    blueLineKey,
    measureM,
    changeWithinM,
    distanceM: 0,
    watershedGroup,
  }
}

/**
 * Where a stream with no road crossing is read: its middle vertex, or, on a line of two vertices, the
 * middle of its one segment. A two-vertex line's "middle vertex" is its upstream end, where the FWA
 * finds nothing upstream on a short reach.
 */
export function streamReadPoint(line: readonly Coordinate[]): Coordinate | undefined {
  if (line.length === 2) {
    const [a, b] = line
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  }
  return line[Math.floor(line.length / 2)]
}

/**
 * The route measure of `point` on an FWA segment: the segment's downstream measure plus the distance
 * along its line, which the FWA digitizes from its downstream end, to the point's nearest place on it.
 * Distances are on the sphere; the route measure is in BC Albers, within a few parts per thousand.
 */
export function measureAlong(line: readonly Coordinate[], downstreamMeasureM: number, point: Coordinate): number {
  const RAD = Math.PI / 180,
    EARTH_M = 6_371_008.8
  const kx = EARTH_M * RAD * Math.cos(point[1] * RAD),
    ky = EARTH_M * RAD
  const local = (c: Coordinate) => [(c[0] - point[0]) * kx, (c[1] - point[1]) * ky] as const
  let along = 0,
    best = Infinity,
    bestAlong = 0
  for (let i = 1; i < line.length; i++) {
    const a = local(line[i - 1]),
      b = local(line[i])
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      length = Math.hypot(dx, dy)
    const t = length ? Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / (length * length))) : 0
    const d = Math.hypot(a[0] + t * dx, a[1] + t * dy)
    if (d < best) {
      best = d
      bestAlong = along + t * length
    }
    along += length
  }
  return downstreamMeasureM + bestAlong
}

/** One line for a reading's downstream structures, or null when there are none. */
export function downstreamText(r: FishAccessReading): string | null {
  const parts: string[] = []
  if (r.humanBarriersDownstream) {
    parts.push(
      `${r.humanBarriersDownstream} human-made barrier${r.humanBarriersDownstream === 1 ? '' : 's'} (crossings or dams)`,
    )
  } else if (r.humanBarrierDownstream) parts.push('a human-made barrier (a crossing or a dam)')
  if (r.hydroDamDownstream) parts.push('a hydro dam')
  else if (r.damDownstream) parts.push('a dam')
  if (r.remediatedDownstream) parts.push('a remediated crossing')
  return parts.length ? `Downstream: ${parts.join(', ')}.` : null
}
