/**
 * The province's fish passage score for a closed-bottom structure (a culvert), from the five
 * measurements of a Phase 1 assessment: stream width ratio, culvert length, embedment, outlet drop
 * and culvert slope. The sum is read as passable (under 15), a potential barrier (15 to 19) or a
 * barrier (over 19); an open-bottom structure is passable and any other structure unknown.
 *
 * Provenance: ported from New Graph Environment's fpr package (MIT, © 2022 fpr authors,
 * https://github.com/NewGraphEnvironment/fpr, `R/fpr_xfm_paw_*.R`, read 20 December 2026), which
 * implements the Ministry of Environment's "Field Assessment for Determining Fish Passage Status of
 * Closed Bottom Structures" (4th ed., 2011). See `NOTICE-NEWGRAPH.md` beside this file.
 *
 * One deliberate difference, measured: fpr scores a missing measurement as low risk (0), but every one
 * of the 1,086 scored culverts in the province's published PSCIS assessments read for the Fraser
 * 2025 report (`PSCIS_ASSESSMENT_SVW`) adds the moderate score for each missing one (stream width
 * ratio 3, embedment 5, outlet drop 5, slope 5; length 0). `missing: 'province'` (the default)
 * reproduces all 1,086 final scores; `missing: 'fpr'` reproduces fpr, which matches 916 of them.
 *
 * A screen of the structure: it never says whether fish live in the stream. Pure: no DOM, no network.
 */

export type CrossingType = 'CBS' | 'OBS' | 'OTHER'
export type BarrierResult = 'Passable' | 'Potential' | 'Barrier' | 'Unknown'
/** How a missing measurement scores: the province's published rule (moderate) or fpr's (low). */
export type MissingRule = 'province' | 'fpr'

/** A Phase 1 assessment's measurements; null where the crew did not record one. */
export interface PassageMeasurements {
  crossingType: CrossingType
  /** Culvert diameter, or the span of a box or arch, m. */
  diameterM: number | null
  /** Culvert length, m. */
  lengthM: number | null
  /** Whether the streambed runs continuously through the barrel; null when not recorded. */
  embedded: boolean | null
  /** Average depth of the embedded streambed, m. */
  embedmentDepthM: number | null
  /** Drop from the outlet invert to the pool or channel below, m. */
  outletDropM: number | null
  /** Culvert slope, %. */
  slopePercent: number | null
  /** Channel width downstream of the structure, m. */
  channelWidthM: number | null
}

export interface PassageScore {
  /** Channel width over diameter, to two places as fpr and the spreadsheet round it; null when either is missing. */
  streamWidthRatio: number | null
  scores: { streamWidthRatio: number; length: number; embedment: number; outletDrop: number; slope: number }
  /** Which of the five were scored for a missing measurement. */
  missing: (keyof PassageScore['scores'])[]
  final: number
  result: BarrierResult
}

/** The protocol's bands: below `low` scores `scores[0]`, below `high` `scores[1]`, else `scores[2]`. */
export const PASSAGE_BANDS = {
  streamWidthRatio: { low: 1, high: 1.3, scores: [0, 3, 6] },
  length: { low: 15, high: 30, scores: [0, 3, 6] },
  outletDrop: { low: 0.15, high: 0.3, scores: [0, 5, 10] },
  slope: { low: 1, high: 3, scores: [0, 5, 10] },
} as const

/** Embedment: none 10; under 0.3 m or at most 20 % of the diameter 5; deeper 0. */
export const EMBEDMENT = { none: 10, shallow: 5, deep: 0, depthM: 0.3, share: 0.2 } as const
/** Final score at or above `potential` is a potential barrier, above `barrier` a barrier. */
export const RESULT_LIMITS = { potential: 15, barrier: 19 } as const

const finite = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)

function band(value: number | null, b: { low: number; high: number; scores: readonly number[] }, missing: number) {
  if (!finite(value)) return missing
  return value < b.low ? b.scores[0] : value < b.high ? b.scores[1] : b.scores[2]
}

/** Channel width over diameter, rounded to two places; null when either is missing or the diameter is 0. */
export function streamWidthRatio(channelWidthM: number | null, diameterM: number | null): number | null {
  if (!finite(channelWidthM) || !finite(diameterM) || diameterM <= 0) return null
  return Math.round((channelWidthM / diameterM) * 100) / 100
}

function embedmentScore(m: PassageMeasurements, rule: MissingRule): { score: number; missing: boolean } {
  if (m.embedded === false) return { score: EMBEDMENT.none, missing: false }
  const missing = { score: rule === 'province' ? EMBEDMENT.shallow : EMBEDMENT.deep, missing: true }
  // The province reads an unanswered embedment as missing; fpr (R's NA) goes on to the depth.
  if (m.embedded === null && rule === 'province') return missing
  if (!finite(m.embedmentDepthM) || !finite(m.diameterM) || m.diameterM <= 0) return missing
  const depth = m.embedmentDepthM
  const shallow = depth / m.diameterM <= EMBEDMENT.share || depth < EMBEDMENT.depthM
  return { score: shallow ? EMBEDMENT.shallow : EMBEDMENT.deep, missing: m.embedded === null }
}

/** The barrier result of a final score, by structure type (fpr's `fpr_xfm_paw_barrier_result`). */
export function barrierResult(crossingType: CrossingType, final: number): BarrierResult {
  if (crossingType === 'OBS') return 'Passable'
  if (crossingType === 'OTHER') return 'Unknown'
  if (final < RESULT_LIMITS.potential) return 'Passable'
  return final <= RESULT_LIMITS.barrier ? 'Potential' : 'Barrier'
}

/** Scores one assessment. An open-bottom or other structure still gets its sums; its result follows its type. */
export function scorePassage(m: PassageMeasurements, rule: MissingRule = 'province'): PassageScore {
  const moderate = (b: { scores: readonly number[] }) => (rule === 'province' ? b.scores[1] : b.scores[0])
  const ratio = streamWidthRatio(m.channelWidthM, m.diameterM)
  const embed = embedmentScore(m, rule)
  const scores = {
    streamWidthRatio: band(ratio, PASSAGE_BANDS.streamWidthRatio, moderate(PASSAGE_BANDS.streamWidthRatio)),
    // A missing length scores low in both the province's records and fpr.
    length: band(m.lengthM, PASSAGE_BANDS.length, 0),
    embedment: embed.score,
    outletDrop: band(m.outletDropM, PASSAGE_BANDS.outletDrop, moderate(PASSAGE_BANDS.outletDrop)),
    slope: band(m.slopePercent, PASSAGE_BANDS.slope, moderate(PASSAGE_BANDS.slope)),
  }
  const missing: PassageScore['missing'] = []
  if (ratio === null) missing.push('streamWidthRatio')
  if (!finite(m.lengthM)) missing.push('length')
  if (embed.missing) missing.push('embedment')
  if (!finite(m.outletDropM)) missing.push('outletDrop')
  if (!finite(m.slopePercent)) missing.push('slope')
  const final = scores.streamWidthRatio + scores.length + scores.embedment + scores.outletDrop + scores.slope
  return { streamWidthRatio: ratio, scores, missing, final, result: barrierResult(m.crossingType, final) }
}

// The replacement fpr suggests -------------------------------------------------------------------

export const FIX_OPEN_BOTTOM = 'Replace with New Open Bottom Structure'
export const FIX_STREAMBED_SIMULATION = 'Replace Structure with Streambed Simulation CBS'

/** fpr's `fpr_xfm_paw_xing_fix_size` defaults. */
export const FIX_RULES = {
  fillDepthM: 3,
  bridgeSpanM: 15,
  channelWidthMaxM: 5,
  fillDepthMultiplier: 3,
  channelWidthMinBridgeM: 2,
  streamWidthMaxSimulationM: 3.5,
  fillDepthMaxM: 5,
  simulationSpanMaxM: 4.5,
  channelWidthToSpanOkM: 4,
  simulationSpanMinM: 3,
} as const

export interface CrossingFix {
  fix: typeof FIX_OPEN_BOTTOM | typeof FIX_STREAMBED_SIMULATION | null
  /** Suggested span or diameter, m, to the nearest 0.5 m; null when no fix is suggested. */
  spanM: number | null
}

/** R's `plyr::round_any(x, 0.5)`, `round(x / 0.5) * 0.5`, with R's round: a half goes to the even neighbour. */
export function roundHalfMetre(x: number): number {
  const r = x * 2
  const down = Math.floor(r)
  const n = r - down === 0.5 ? (down % 2 === 0 ? down : down + 1) : Math.round(r)
  return n / 2
}

/**
 * fpr's first suggestion of a replacement for a barrier or potential barrier: an open-bottom structure
 * (15 m, longer for deep fill and wide channels) or a streambed-simulation culvert (3 m, 4.5 m under
 * deep fill on a narrow channel). A planning figure in fpr's own words, never a design.
 */
export function suggestCrossingFix(
  result: BarrierResult | string,
  channelWidthM: number | null,
  fillDepthM: number | null,
  rules: typeof FIX_RULES = FIX_RULES,
): CrossingFix {
  if (result === 'Passable' || result === 'Unknown') return { fix: null, spanM: null }
  const blocking = result === 'Barrier' || result === 'Potential'
  const width = finite(channelWidthM) ? channelWidthM : null
  const fill = finite(fillDepthM) ? fillDepthM : null
  // R's NA comparisons fall through `case_when` to its TRUE branch: a blocking crossing of unknown width simulates.
  const bridge = blocking && width !== null && width >= rules.channelWidthMinBridgeM
  let fix: CrossingFix['fix'] = bridge ? FIX_OPEN_BOTTOM : FIX_STREAMBED_SIMULATION
  let span: number | null = bridge ? rules.bridgeSpanM : rules.simulationSpanMinM
  const fillOver = fill === null ? null : fill - rules.fillDepthM
  if (blocking && fillOver !== null && fillOver > 0 && fix === FIX_OPEN_BOTTOM)
    span = rules.bridgeSpanM + rules.fillDepthMultiplier * fillOver
  if (width !== null && span < width + rules.channelWidthToSpanOkM && width > rules.channelWidthMaxM)
    span = width - rules.channelWidthMaxM + span
  if (
    blocking &&
    width !== null &&
    fill !== null &&
    width > rules.channelWidthMinBridgeM &&
    width <= rules.streamWidthMaxSimulationM &&
    fill > rules.fillDepthMaxM
  ) {
    fix = FIX_STREAMBED_SIMULATION
    span = rules.simulationSpanMaxM
  }
  return { fix, spanM: roundHalfMetre(span) }
}
