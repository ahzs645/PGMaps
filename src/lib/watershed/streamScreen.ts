import { classEdgesNear, modelledChannelWidthM, OTHER_STREAM_EDGE_M } from './modelledWidth'
import { EMPTY_STREAM_ASSESSMENT, suggestRiparianClass, type StreamAssessment } from './streamClass'

/** Inputs tied to a mapped reach. The rainfall is an upstream annual mean, never a storm intensity. */
export interface ReachHydrology {
  upstreamAreaHa?: number
  mapUpstreamMm?: number
  channelWidthM?: number
  widthSource?: string
}
export function readReachHydrology(raw: unknown): ReachHydrology | undefined {
  if (!raw || typeof raw !== 'object') return
  const data = raw as Record<string, unknown>
  const value = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined)
  const upstreamAreaHa = value(data.upstreamAreaHa ?? data.upstream_area_ha)
  const mapUpstreamMm = value(data.mapUpstreamMm ?? data.map_upstream)
  const channelWidthM = value(data.channelWidthM ?? data.channel_width)
  const source = data.widthSource ?? data.channel_width_source
  const widthSource = typeof source === 'string' ? source.slice(0, 64) : undefined
  if (upstreamAreaHa || mapUpstreamMm || channelWidthM)
    return { upstreamAreaHa, mapUpstreamMm, channelWidthM, widthSource }
}

export interface StreamInputs {
  assessment?: StreamAssessment
  reach?: ReachHydrology
  /** A possible closed-bottom single barrel tied to this crossing. */
  diameterM?: number
}

/** BC FPPR s.47 scenarios. Never use a width, DEM gradient or passage barrier as a fish determination. */
export function screenStream({ assessment = EMPTY_STREAM_ASSESSMENT, reach, diameterM }: StreamInputs) {
  const supplied = assessment.importedClass?.trim().toUpperCase()
  const excluded = supplied === 'NCD' || supplied === 'NVC'
  const calculated = modelledChannelWidthM(reach?.upstreamAreaHa ?? 0, reach?.mapUpstreamMm ?? 0)
  const value = assessment.channelWidthM ?? reach?.channelWidthM ?? calculated
  const widthM = excluded || value === null || !Number.isFinite(value) || value <= 0 ? null : value
  const source =
    widthM == null
      ? null
      : assessment.channelWidthM != null
        ? (assessment.widthBasis ?? 'entered')
        : reach?.channelWidthM != null
          ? (reach.widthSource ?? 'source')
          : 'area and precipitation'
  const estimate = widthM !== null && !(assessment.channelWidthM != null && assessment.widthBasis === 'field')
  const suggestion = suggestRiparianClass({
    ...assessment,
    channelWidthM: widthM,
    widthBasis: estimate ? 'estimate' : assessment.widthBasis,
  })
  const edges =
    widthM === null
      ? []
      : classEdgesNear(widthM).filter(
          (e) =>
            suggestion.alternatives ||
            (['S5', 'S6'].includes(suggestion.riparianClass ?? '')
              ? e === OTHER_STREAM_EDGE_M
              : e !== OTHER_STREAM_EDGE_M),
        )
  const ratio = diameterM && diameterM > 0 && Number.isFinite(diameterM) && widthM !== null ? widthM / diameterM : null
  return {
    source,
    widthM,
    estimate,
    nearEdgesM: estimate ? edges : [],
    importedClass: assessment.importedClass,
    excluded,
    fish: assessment.fish,
    communityWatershed: assessment.communityWatershed,
    candidate: suggestion.riparianClass,
    alternatives: suggestion.alternatives,
    outstanding: excluded ? ['Verify drainage type in the field'] : suggestion.outstanding,
    widthRatio: ratio,
    constriction: ratio === null ? null : constrictionBand(ratio),
  } as const
}

/** BC MoE 2011 stream width ratio bands: channel width ÷ culvert width. */
export const STREAM_WIDTH_RATIO = {
  moderateFrom: 1.0,
  highFrom: 1.3,
  points: { low: 0, moderate: 3, high: 6 },
  locator:
    'BC MoE (2011) Field Assessment for Determining Fish Passage Status of Closed Bottom Structures, stream width ratio',
} as const

export function constrictionBand(ratio: number) {
  const band =
    ratio < STREAM_WIDTH_RATIO.moderateFrom
      ? ('low' as const)
      : ratio < STREAM_WIDTH_RATIO.highFrom - 1e-9
        ? ('moderate' as const)
        : ('high' as const)
  return band
}

/** Component bands observed in BC PSCIS round CBS assessments. No total or barrier verdict.
 * An invert difference cannot establish the outlet drop to the downstream water surface. */
export const PASSAGE_THRESHOLDS = { lengthM: [15, 30], slopePercent: [1, 3], outletDropM: [0.15, 0.3] } as const
export function passageComponents(input: {
  lengthM?: number | null
  slopePercent?: number | null
  outletDropM?: number | null
  ratio?: number | null
}) {
  function points(value: number | null | undefined, [moderate, high]: readonly number[], weight: number) {
    if (value == null || !Number.isFinite(value) || value < 0) return null
    return value < moderate ? 0 : value < high ? weight : 2 * weight
  }
  const { ratio } = input
  return {
    length: input.lengthM ? points(input.lengthM, PASSAGE_THRESHOLDS.lengthM, 3) : null,
    slope: points(input.slopePercent, PASSAGE_THRESHOLDS.slopePercent, 5),
    drop: points(input.outletDropM, PASSAGE_THRESHOLDS.outletDropM, 5),
    width:
      ratio != null && Number.isFinite(ratio) && ratio > 0 ? STREAM_WIDTH_RATIO.points[constrictionBand(ratio)] : null,
  }
}
