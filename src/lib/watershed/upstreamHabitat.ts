/**
 * The stream network upstream of a point on the Freshwater Atlas and what bcfishpass models on it:
 * per species, the length fish can reach and the length of spawning and rearing habitat, all of it
 * and the part below the next human-made barrier upstream, as bcfishpass's `crossings_vw` reports for a
 * crossing (`total_network_km`, `ch_spawning_km`, `co_rearing_belowupstrbarriers_km` …), but for any
 * point, read live in the browser.
 *
 * Two reads from the public FWA API (`fwaApi.ts`): fwapg's `fwa_upstreamtrace` gives the FWA stream
 * features upstream of the point (the first cut at it), and bcfishpass's `streams_vw` gives its own
 * pieces of those features (split at every barrier, crossing and habitat change) with its flags. Summed
 * here, they reproduce the numbers New Graph's Fraser 2025 report printed from bcfishpass for its
 * crossings (`upstreamHabitat.test.ts`). The method is bcfishpass's (Apache-2.0, smnorris/bcfishpass);
 * fresh and link (New Graph Environment, MIT) re-implement it in R; nothing here is copied from either.
 *
 * Context only: modelled habitat, never a finding that a stream is or is not fish-bearing. Pure.
 */

/** bcfishpass's species, in its order; `rears: false` for those with no freshwater rearing model. */
export const HABITAT_SPECIES = [
  { key: 'bt', label: 'Bull trout', rears: true },
  { key: 'ch', label: 'Chinook', rears: true },
  { key: 'cm', label: 'Chum', rears: false },
  { key: 'co', label: 'Coho', rears: true },
  { key: 'pk', label: 'Pink', rears: false },
  { key: 'sk', label: 'Sockeye', rears: true },
  { key: 'st', label: 'Steelhead', rears: true },
  { key: 'wct', label: 'Westslope cutthroat', rears: true },
] as const
export type HabitatSpecies = (typeof HABITAT_SPECIES)[number]['key']

/** FWA edge types bcfishpass counts as stream (single line, double-line main flow, canals). */
export const STREAM_EDGE_TYPES: ReadonlySet<number> = new Set([1000, 1100, 2000, 2300])

/** bcfishpass's gradient classes (upper limits); the first is split into stream and waterbody. */
export const SLOPE_CLASSES = [
  { key: '03', max: 0.03 },
  { key: '05', max: 0.05 },
  { key: '08', max: 0.08 },
  { key: '15', max: 0.15 },
  { key: '22', max: 0.22 },
  { key: '30', max: 0.3 },
] as const

export interface TracedStream {
  linearFeatureId: number
  blueLineKey: number
  measureM: number
  upstreamMeasureM: number
  lengthM: number
  edgeType: number
  gradient: number | null
  channelWidthM: number | null
  watershedGroup: string | null
  geometry: GeoJSON.LineString | GeoJSON.MultiLineString | null
}

/** A bcfishpass flag: null where the species is not modelled in the watershed group (its -9). */
type Flags = Partial<Record<HabitatSpecies, number | null>>

export interface HabitatSegment {
  id: string
  linearFeatureId: number
  blueLineKey: number
  measureM: number
  upstreamMeasureM: number
  lengthM: number
  edgeType: number
  inWaterbody: boolean
  gradient: number | null
  channelWidthM: number | null
  madM3s: number | null
  streamOrder: number | null
  streamOrderParent: number | null
  /** bcfishpass's ids of the human-made barriers downstream, nearest first. */
  barriersDownstream: string[]
  access: Flags
  spawning: Flags
  rearing: Flags
  geometry: GeoJSON.LineString | GeoJSON.MultiLineString | null
}

/** The properties asked of `bcfishpass.streams_vw`; nothing else. */
export const HABITAT_SEGMENT_PROPERTIES = [
  'segmented_stream_id',
  'linear_feature_id',
  'blue_line_key',
  'downstream_route_measure',
  'upstream_route_measure',
  'length_metre',
  'edge_type',
  'waterbody_key',
  'gradient',
  'channel_width',
  'mad_m3s',
  'stream_order',
  'stream_order_parent',
  'barriers_anthropogenic_dnstr',
  ...HABITAT_SPECIES.flatMap((s) => [`access_${s.key}`, `spawning_${s.key}`, ...(s.rears ? [`rearing_${s.key}`] : [])]),
  'access_salmon',
] as const

const finite = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function features(body: unknown): { properties?: Record<string, unknown>; geometry?: unknown }[] {
  const list = (body as { features?: unknown } | null)?.features
  if (!Array.isArray(list)) throw Error('The FWA API returned no feature list.')
  return list
}

function lineal(g: unknown): TracedStream['geometry'] {
  const t = (g as { type?: unknown } | null)?.type
  return t === 'LineString' || t === 'MultiLineString' ? (g as TracedStream['geometry']) : null
}

/** `fwa_upstreamtrace`'s features. */
export function parseUpstreamTrace(body: unknown): TracedStream[] {
  return features(body).flatMap((f) => {
    const p = f.properties ?? {}
    const id = finite(p.linear_feature_id),
      blk = finite(p.blue_line_key),
      down = finite(p.downstream_route_measure),
      up = finite(p.upstream_route_measure),
      len = finite(p.length_metre)
    if (id === null || blk === null || down === null || up === null || len === null) return []
    return [
      {
        linearFeatureId: id,
        blueLineKey: blk,
        measureM: down,
        upstreamMeasureM: up,
        lengthM: len,
        edgeType: finite(p.edge_type) ?? 0,
        gradient: finite(p.gradient),
        channelWidthM: finite(p.channel_width),
        watershedGroup: typeof p.watershed_group_code === 'string' ? p.watershed_group_code : null,
        geometry: lineal(f.geometry),
      },
    ]
  })
}

const flag = (v: unknown) => {
  const n = finite(v)
  return n === null || n < 0 ? null : n
}

/** `bcfishpass.streams_vw`'s pieces. */
export function parseHabitatSegments(body: unknown): HabitatSegment[] {
  return features(body).flatMap((f) => {
    const p = f.properties ?? {}
    const id = finite(p.linear_feature_id),
      blk = finite(p.blue_line_key),
      down = finite(p.downstream_route_measure),
      len = finite(p.length_metre)
    if (id === null || blk === null || down === null || len === null) return []
    const access: Flags = {},
      spawning: Flags = {},
      rearing: Flags = {}
    for (const s of HABITAT_SPECIES) {
      access[s.key] = flag(p[`access_${s.key}`])
      spawning[s.key] = flag(p[`spawning_${s.key}`])
      if (s.rears) rearing[s.key] = flag(p[`rearing_${s.key}`])
    }
    const barriers = typeof p.barriers_anthropogenic_dnstr === 'string' ? p.barriers_anthropogenic_dnstr : ''
    return [
      {
        id: String(p.segmented_stream_id ?? `${blk}.${down}`),
        linearFeatureId: id,
        blueLineKey: blk,
        measureM: down,
        upstreamMeasureM: finite(p.upstream_route_measure) ?? down + len,
        lengthM: len,
        edgeType: finite(p.edge_type) ?? 0,
        inWaterbody: p.waterbody_key != null,
        gradient: finite(p.gradient),
        channelWidthM: finite(p.channel_width),
        madM3s: finite(p.mad_m3s),
        streamOrder: finite(p.stream_order),
        streamOrderParent: finite(p.stream_order_parent),
        barriersDownstream: barriers.split(';').filter(Boolean),
        access,
        spawning,
        rearing,
        geometry: lineal(f.geometry),
      },
    ]
  })
}

/**
 * bcfishpass's pieces upstream of the point: every piece of a traced feature, those of the feature the
 * trace starts on only above the point, the piece the point falls in cut there (its length pro rata).
 */
export function upstreamPieces(trace: readonly TracedStream[], segments: readonly HabitatSegment[]): HabitatSegment[] {
  const start = new Map(trace.map((t) => [t.linearFeatureId, t.measureM]))
  return segments.flatMap((s) => {
    const from = start.get(s.linearFeatureId)
    if (from === undefined) return []
    if (s.upstreamMeasureM <= from + 0.01) return []
    if (s.measureM >= from - 0.01) return [s]
    const share = (s.upstreamMeasureM - from) / (s.upstreamMeasureM - s.measureM)
    return [{ ...s, measureM: from, lengthM: s.lengthM * share, geometry: lineAbove(s.geometry, 1 - share) }]
  })
}

/**
 * The part of an FWA line above `fraction` of its length from its downstream end (the FWA digitizes
 * lines from downstream up), so a piece cut at the point is drawn from the point. Lengths on the local
 * plane: within a fraction of a percent over a piece's few hundred metres.
 */
export function lineAbove(
  geometry: HabitatSegment['geometry'],
  fraction: number,
): GeoJSON.LineString | GeoJSON.MultiLineString | null {
  if (!geometry) return null
  const line = geometry.type === 'LineString' ? geometry.coordinates : geometry.coordinates.flat()
  if (line.length < 2 || !(fraction > 0)) return geometry
  const kx = Math.cos((line[0][1] * Math.PI) / 180)
  const step = (a: GeoJSON.Position, b: GeoJSON.Position) => Math.hypot((b[0] - a[0]) * kx, b[1] - a[1])
  let total = 0
  for (let i = 1; i < line.length; i++) total += step(line[i - 1], line[i])
  let left = total * Math.min(fraction, 1)
  for (let i = 1; i < line.length; i++) {
    const d = step(line[i - 1], line[i])
    if (d > 0 && left <= d) {
      const t = left / d
      const a = line[i - 1],
        b = line[i]
      const cut = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
      return { type: 'LineString', coordinates: [cut, ...line.slice(i).map((c) => [c[0], c[1]])] }
    }
    left -= d
  }
  return { type: 'LineString', coordinates: line.slice(-2).map((c) => [c[0], c[1]]) }
}

export interface SpeciesHabitat {
  key: HabitatSpecies
  label: string
  /** False where bcfishpass does not model the species in the watershed group. */
  modelled: boolean
  networkKm: number
  streamKm: number
  spawningKm: number
  rearingKm: number | null
  spawningRearingKm: number
  belowBarriers: { networkKm: number; spawningKm: number; rearingKm: number | null; spawningRearingKm: number }
}

export interface UpstreamSummary {
  totalNetworkKm: number
  totalStreamKm: number
  belowBarriers: { networkKm: number; streamKm: number }
  /** km by gradient class: `03_waterbodies`, `03`, `05` … `30`, as bcfishpass reports them. */
  slopeClassesKm: Record<string, number>
  /** Human-made barriers upstream (bcfishpass ids), nearest first along each branch, once each. */
  barriersUpstream: string[]
  species: SpeciesHabitat[]
  /** km the trace holds that bcfishpass has no piece for (a mismatch of versions): 0 when they agree. */
  unmatchedKm: number
}

const km = (m: number) => Math.round(m) / 1000

/**
 * Sums the pieces above a point. "Below barriers" keeps the pieces with no human-made barrier between
 * them and the point: a piece whose downstream barriers are only the point's own (and the crossing at
 * it, `crossingId`). The point's own are those of the lowest piece on the feature the trace starts on
 * (`startFeatureId`, the trace's first; without it, the lowest piece of all).
 */
export function summarizeUpstream(
  pieces: readonly HabitatSegment[],
  options: { crossingId?: string | null; traceLengthM?: number; startFeatureId?: number } = {},
): UpstreamSummary {
  const onStart = pieces.filter(
    (p) => options.startFeatureId === undefined || p.linearFeatureId === options.startFeatureId,
  )
  const first = [...onStart].sort((a, b) => a.measureM - b.measureM)[0]
  const own = new Set(first ? first.barriersDownstream : [])
  if (options.crossingId) own.add(options.crossingId)
  const isBelow = (s: HabitatSegment) => s.barriersDownstream.every((b) => own.has(b))
  const total = (list: readonly HabitatSegment[]) => list.reduce((m, s) => m + s.lengthM, 0)
  const stream = (s: HabitatSegment) => STREAM_EDGE_TYPES.has(s.edgeType)
  const below = pieces.filter(isBelow)
  const slope: Record<string, number> = { '03_waterbodies': 0 }
  for (const c of SLOPE_CLASSES) slope[c.key] = 0
  for (const s of pieces) {
    if (s.gradient === null) continue
    const c = SLOPE_CLASSES.find((k) => s.gradient! < k.max)
    if (!c) continue
    slope[c.key === '03' && s.inWaterbody ? '03_waterbodies' : c.key] += s.lengthM
  }
  const upstream = new Set<string>()
  for (const s of pieces) for (const b of s.barriersDownstream) if (!own.has(b)) upstream.add(b)
  const species = HABITAT_SPECIES.map((sp): SpeciesHabitat => {
    const on = (f: Flags) => (f[sp.key] ?? 0) > 0
    const accessible = (s: HabitatSegment) => on(s.access)
    const spawn = (s: HabitatSegment) => on(s.spawning)
    const rear = (s: HabitatSegment) => sp.rears && on(s.rearing)
    const sums = (list: readonly HabitatSegment[]) => ({
      networkKm: km(total(list.filter(accessible))),
      spawningKm: km(total(list.filter(spawn))),
      rearingKm: sp.rears ? km(total(list.filter(rear))) : null,
      spawningRearingKm: km(total(list.filter((s) => spawn(s) || rear(s)))),
    })
    const all = sums(pieces)
    return {
      key: sp.key,
      label: sp.label,
      modelled: pieces.some((s) => s.access[sp.key] != null),
      ...all,
      streamKm: km(total(pieces.filter((s) => accessible(s) && stream(s)))),
      belowBarriers: sums(below),
    }
  })
  const traced = options.traceLengthM
  return {
    totalNetworkKm: km(total(pieces)),
    totalStreamKm: km(total(pieces.filter(stream))),
    belowBarriers: { networkKm: km(total(below)), streamKm: km(total(below.filter(stream))) },
    slopeClassesKm: Object.fromEntries(Object.entries(slope).map(([k, m]) => [k, km(m)])),
    barriersUpstream: [...upstream],
    species,
    unmatchedKm: traced === undefined ? 0 : Math.max(0, km(traced - total(pieces))),
  }
}

/** Which flag a piece carries for a species, for drawing: the strongest of spawning, rearing, access. */
export function habitatOf(s: HabitatSegment, species: HabitatSpecies): 'spawning' | 'rearing' | 'accessible' | 'none' {
  if ((s.spawning[species] ?? 0) > 0) return 'spawning'
  if ((s.rearing[species] ?? 0) > 0) return 'rearing'
  return (s.access[species] ?? 0) > 0 ? 'accessible' : 'none'
}
