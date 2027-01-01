/**
 * A channel width estimated from the stream's place in the Freshwater Atlas network, for a stream
 * with no width measured nearby. bcfishpass models a segment's width from its upstream area and the
 * mean annual precipitation over it; the public FWA API serves that width, or the crew width that
 * replaced it, with the two inputs. Where it has no width, the same formula is applied here to its
 * inputs. Pure: no DOM or network access (the read is `modelledWidthService.ts`).
 *
 * Round Prince George it gave the crew's S1–S4 width class at 68 % of 2,561 stream sample sites and
 * 62 % of 1,077 culvert assessments; two crews on one segment agreed on 72 %. It reads wide (×1.16
 * against sample sites, ×1.54 against culverts), and near a class edge it is a coin toss
 * (`docs/research/stream-class-methods-2026-12-17.md`). It is an estimate (`widthBasis: 'estimate'`),
 * never a fish determination, and never moves a stream to S5 or S6.
 *
 * Contains information from BCFISHPASS, which is made available here under the Open Database
 * License (ODbL).
 */
import { distanceToLineM } from './distanceToLine'
import type { Coordinate } from './surfaceGrid'

/** ln w = a + b ln(upstream area, ha) + c ln(mean annual precipitation upstream, mm), from 356 modelled segments. */
export const MODELLED_WIDTH_FORMULA = { a: -5.117, b: 0.456, c: 0.484 } as const
/** Half of crew widths at stream sample sites were within this factor of the estimate. */
export const MODELLED_WIDTH_SPREAD = 1.41
/** An estimate within this factor of a class edge leaves the class to a field width. */
export const CLASS_EDGE_FACTOR = 1.5
/** FPPR s. 47 width edges: S4 | S3 | S2 | S1-B for fish streams, S6 | S5 for the rest. */
export const FISH_STREAM_EDGES_M = [1.5, 5, 20] as const
export const OTHER_STREAM_EDGE_M = 3
/** A segment further than this from the point is not the stream asked about. */
export const MAX_SEGMENT_DISTANCE_M = 60

export const MODELLED_WIDTH_ATTRIBUTION =
  'Contains information from BCFISHPASS, which is made available here under the Open Database License (ODbL).'

/** One FWA stream segment as the FWA API serves it, with the fields the width needs. */
export interface FwaWidthSegment {
  linearFeatureId: number
  blueLineKey: number
  streamOrder: number | null
  /** Rise over run, 0.05 for 5 %. */
  gradient: number | null
  upstreamAreaHa: number | null
  /** Mean annual precipitation over the area upstream, mm. */
  mapUpstreamMm: number | null
  channelWidthM: number | null
  /** `MODELLED`, `FIELD_MEASURMENT` (sic), `FWA_RIVERS_POLY` or null. */
  channelWidthSource: string | null
  line: Coordinate[]
}

export type WidthEstimateSource = 'bcfishpass-model' | 'bcfishpass-field' | 'river-polygon' | 'formula'

export interface WidthEstimate {
  widthM: number
  source: WidthEstimateSource
  /**
   * The formula's own width from the segment's upstream area and precipitation, also where the API
   * serves a crew width: a crew width is listed with the other field widths, the model beside it.
   */
  formulaM: number | null
  /** The range holding half of crew widths for an estimate (the source's own width for the others). */
  rangeM: [number, number]
  /** The class edges within `CLASS_EDGE_FACTOR` of the width: their class needs a field width. */
  nearEdgesM: number[]
  segment: FwaWidthSegment
  distanceM: number
}

const SOURCE: Record<string, WidthEstimateSource> = {
  MODELLED: 'bcfishpass-model',
  FIELD_MEASURMENT: 'bcfishpass-field',
  FIELD_MEASUREMENT: 'bcfishpass-field',
  FWA_RIVERS_POLY: 'river-polygon',
}

export const WIDTH_ESTIMATE_LABELS: Record<WidthEstimateSource, string> = {
  'bcfishpass-model': 'bcfishpass model (upstream area and precipitation)',
  'bcfishpass-field': 'crew width on this segment, as bcfishpass holds it',
  'river-polygon': 'width of the mapped river polygon',
  formula: 'bcfishpass formula on the segment’s upstream area and precipitation',
}

/** bcfishpass's width for an upstream area (ha) and mean annual precipitation (mm). */
export function modelledChannelWidthM(upstreamAreaHa: number, mapUpstreamMm: number): number | null {
  if (
    !Number.isFinite(upstreamAreaHa) ||
    !Number.isFinite(mapUpstreamMm) ||
    !(upstreamAreaHa > 0) ||
    !(mapUpstreamMm > 0)
  )
    return null
  const { a, b, c } = MODELLED_WIDTH_FORMULA
  return Math.exp(a + b * Math.log(upstreamAreaHa) + c * Math.log(mapUpstreamMm))
}

/** The edges a width is close enough to that its class can't be read from an estimate. */
export function classEdgesNear(widthM: number, factor: number = CLASS_EDGE_FACTOR): number[] {
  return [...FISH_STREAM_EDGES_M, OTHER_STREAM_EDGE_M]
    .filter((edge) => Math.abs(Math.log(widthM / edge)) <= Math.log(factor))
    .sort((x, y) => x - y)
}

const finite = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

/** One feature of the API's answer, or null when it lacks what a width needs. */
export function parseFwaWidthSegment(feature: unknown): FwaWidthSegment | null {
  if (!feature || typeof feature !== 'object') return null
  const f = feature as { properties?: Record<string, unknown>; geometry?: { type?: string; coordinates?: unknown } }
  const p = f.properties
  if (!p || f.geometry?.type !== 'LineString' || !Array.isArray(f.geometry.coordinates)) return null
  const line = (f.geometry.coordinates as unknown[])
    .filter((c): c is number[] => Array.isArray(c) && finite(c[0]) !== null && finite(c[1]) !== null)
    .map((c) => [c[0], c[1]] as Coordinate)
  const id = finite(p.linear_feature_id),
    blueLine = finite(p.blue_line_key)
  if (id === null || blueLine === null || line.length < 2) return null
  const width = finite(p.channel_width)
  return {
    linearFeatureId: id,
    blueLineKey: blueLine,
    streamOrder: finite(p.stream_order),
    gradient: finite(p.gradient),
    upstreamAreaHa: finite(p.upstream_area_ha),
    mapUpstreamMm: finite(p.map_upstream),
    channelWidthM: width !== null && width > 0 ? width : null,
    channelWidthSource: typeof p.channel_width_source === 'string' ? p.channel_width_source : null,
    line,
  }
}

/** The width for the segment nearest `point` (on `blueLineKey` when given), or null with none in reach. */
export function widthEstimateAt(
  point: Coordinate,
  segments: readonly FwaWidthSegment[],
  blueLineKey?: number | null,
): WidthEstimate | null {
  const nearest = segments
    .filter((s) => blueLineKey == null || s.blueLineKey === blueLineKey)
    .map((segment) => ({ segment, distanceM: distanceToLineM(point, segment.line) }))
    .filter((s) => s.distanceM <= MAX_SEGMENT_DISTANCE_M)
    .sort((x, y) => x.distanceM - y.distanceM || x.segment.linearFeatureId - y.segment.linearFeatureId)[0]
  if (!nearest) return null
  const { segment } = nearest
  const served = segment.channelWidthM !== null ? (SOURCE[segment.channelWidthSource ?? ''] ?? null) : null
  const formula = modelledChannelWidthM(segment.upstreamAreaHa ?? 0, segment.mapUpstreamMm ?? 0)
  const widthM = served ? segment.channelWidthM : formula
  if (widthM === null) return null
  const source = served ?? 'formula'
  const estimated = source === 'bcfishpass-model' || source === 'formula'
  const rounded = Math.round(widthM * 100) / 100
  return {
    widthM: rounded,
    source,
    formulaM: formula === null ? null : Math.round(formula * 100) / 100,
    rangeM: estimated
      ? [
          Math.round((widthM / MODELLED_WIDTH_SPREAD) * 100) / 100,
          Math.round(widthM * MODELLED_WIDTH_SPREAD * 100) / 100,
        ]
      : [rounded, rounded],
    nearEdgesM: classEdgesNear(widthM),
    ...nearest,
  }
}
