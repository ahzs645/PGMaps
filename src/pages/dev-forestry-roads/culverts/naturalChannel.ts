import { STREAM_WIDTH_RATIO, constrictionBand } from '../../../lib/watershed/streamScreen'
/**
 * A natural-channel reading at a stream crossing: a cross-section of the existing ground sampled
 * square to the stream a short way upstream of the road, and from it a **candidate** bankfull
 * width, depth and area, with the screens built on them.
 *
 * Everything here is a candidate for a reviewer. Nothing is written to a stream or a culvert, no
 * riparian class is decided, and no fish-passage status is given: a reviewer's click on **Use**
 * is the only way a width read here reaches a stream's `channelWidthM`.
 *
 * Methods, from the published sources (route A; no plugin code was read):
 * - Bankfull is the lowest stage at which the waterline spreads onto a bench: the first peak of
 *   Riley's bench index, the change of top width per unit rise of stage (Riley, S.J. 1972, "A
 *   comparison of morphometric measures of bankfull", J. Hydrology 17: 23-31). The width-to-depth
 *   ratio's minimum (Wolman, M.G. 1955, USGS Prof. Paper 271) is reported beside it as a second
 *   indicator, never in its place.
 * - The opening check is the Engineering Manual's high-water estimation method for stream culverts:
 *   the high-water (mean annual flood) cross-section times three gives the Q100 opening, for
 *   non-major stream culverts only (BC Ministry of Forests Engineering Manual, rev. 1 Aug 2018,
 *   s. 3.6.7, p. 79, Figure 3-4).
 * - The width screen is the stream width ratio, channel width ÷ culvert width, of BC Ministry of
 *   Environment (2011) "Field Assessment for Determining Fish Passage Status of Closed Bottom
 *   Structures", 4th ed.: under 1.0 low (0 points), 1.0 to below 1.3 moderate (3), 1.3 and up high (6).
 *   The ratio's definition and the 1.2 → 3 example are from Thompson (MoE), "Assessing Fish Passage
 *   at Culverts"; the inclusive 1.3 edge follows the six exact 1.3 round
 *   pipe observations in the PG PSCIS check (scripts/watershed-atlas/stream-check).
 *
 * Free of DOM and network access.
 */
import type { Culvert } from '../engineeringTypes'
import type { Crossing } from '../types'
import type { CulvertCheckResult } from './culvertChecks'
import { barrelOpeningArea, culvertBarrels, culvertPurposeOf, culvertShapeOf, culvertSpanM } from './culvertShape'

import { formatSectionValue as trim, type BankfullReading } from '../../../lib/watershed/channelSection'
export * from '../../../lib/watershed/channelSection'

/** The stream crossing a culvert sits at: its own stream's nearest crossing, else the nearest within `withinM`. */
export function crossingForCulvert(
  culvert: Pick<Culvert, 'chainage' | 'sourceFeatureId'>,
  crossings: readonly Crossing[],
  withinM = 15,
): Crossing | null {
  const streams = crossings.filter((c) => c.kind === 'stream')
  const own = culvert.sourceFeatureId ? streams.filter((c) => c.featureId === culvert.sourceFeatureId) : []
  const pool = own.length ? own : streams.filter((c) => Math.abs(c.chainage - culvert.chainage) <= withinM)
  return pool.reduce<Crossing | null>(
    (best, c) =>
      !best || Math.abs(c.chainage - culvert.chainage) < Math.abs(best.chainage - culvert.chainage) ? c : best,
    null,
  )
}

// ---------------------------------------------------------------------------------------------
// Checks. Shaped like `CulvertCheckResult` so `culvertChecks` can list them; each is a screen.

export type NaturalChannelCheckId = 'bankfull-area' | 'stream-width-ratio'
export type NaturalChannelCheckResult = Omit<CulvertCheckResult, 'id'> & { id: NaturalChannelCheckId }

/** EM rev. 2018 s. 3.6.7: the Q100 opening is three times the high-water (mean annual flood) section. */
export const HIGH_WATER_AREA_RULE = {
  factor: 3,
  locator: 'Engineering Manual (rev. 1 Aug 2018) s. 3.6.7, p. 79, Figure 3-4',
} as const

export { STREAM_WIDTH_RATIO } from '../../../lib/watershed/streamScreen'

export interface BankfullAreaCheckInput {
  culvert: Culvert
  /** The crossing's reading; null when none was taken. */
  reading: BankfullReading | null
  /** `classifyCulvert(...).major`: the method is for non-major culverts only. */
  major?: boolean | null
  /** The crossing record that replaces this culvert's allowance names an embedded culvert. */
  embeddedStructure?: boolean
}

/** Stream culverts only; null for a cross-drain. */
export function bankfullAreaCheck(input: BankfullAreaCheckInput): NaturalChannelCheckResult | null {
  const { culvert, reading } = input
  if (culvertPurposeOf(culvert) !== 'stream') return null
  const base = {
    id: 'bankfull-area' as const,
    label: 'Opening is at least 3 × the candidate bankfull area',
    judgedOn: `High-water method: required opening = ${HIGH_WATER_AREA_RULE.factor} × the high-water cross-section, non-major stream culverts only. The section is read from the terrain, a candidate, not a field measurement`,
    locator: HIGH_WATER_AREA_RULE.locator,
  }
  if (!reading || reading.state !== 'read' || reading.areaM2 === null)
    return { ...base, state: 'not-assessed', result: reading?.reason ?? 'No channel reading at this crossing.' }
  if (!reading.usable)
    return {
      ...base,
      state: 'not-assessed',
      result:
        reading.flags.find((f) => f.id === 'unresolved' || f.id === 'coarse')?.text ??
        'The channel reading is not usable.',
    }
  const embedded = (culvert.embedmentM ?? 0) > 0 || !!input.embeddedStructure
  if (embedded)
    return {
      ...base,
      state: 'not-assessed',
      result: 'Embedded: the streambed inside the barrel is not deducted from the opening.',
    }
  const opening = barrelOpeningArea(culvert),
    barrels = culvertBarrels(culvert)
  const openingM2 = opening.areaM2 * barrels
  const requiredM2 = HIGH_WATER_AREA_RULE.factor * reading.areaM2
  const openingText = `opening ${trim(openingM2)} m²${barrels > 1 ? ` (${barrels} barrels)` : ''}${opening.approximate ? ' (approximate: no end area entered)' : ''}`
  if (input.major === true)
    return {
      ...base,
      state: 'note',
      result: `A major culvert: the high-water method is not for major culverts or professional designs. For reference, 3 × ${trim(reading.areaM2)} m² = ${trim(requiredM2)} m² against the ${openingText}.`,
    }
  if (reading.lowerBound) {
    if (openingM2 < requiredM2 - 1e-9)
      return {
        ...base,
        state: 'not-met',
        result: `Needs at least ${trim(requiredM2)} m² (3 × at least ${trim(reading.areaM2)} m²; the bed may be a water surface); ${openingText}.`,
      }
    return {
      ...base,
      state: 'not-assessed',
      result: `The bed may be a water surface, so the channel's area is at least ${trim(reading.areaM2)} m² and the requirement at least ${trim(requiredM2)} m²; the ${openingText} clears that floor, but the full requirement is not known.`,
    }
  }
  return {
    ...base,
    state: openingM2 >= requiredM2 - 1e-9 ? 'met' : 'not-met',
    result: `Needs ${trim(requiredM2)} m² (3 × ${trim(reading.areaM2)} m²); ${openingText}.`,
  }
}

/** A channel width with what it rests on. */
export interface ChannelWidthEvidence {
  widthM: number
  /** `recorded`: the stream's own channel width; `terrain`: a candidate read here. */
  source: 'recorded' | 'terrain'
  text: string
}

/**
 * The width the ratio uses: the stream's recorded channel width when there is one (the reviewer's),
 * else a usable terrain candidate, else none.
 */
export function channelWidthEvidence(
  recordedWidthM: number | null | undefined,
  reading: BankfullReading | null,
): ChannelWidthEvidence | null {
  if (recordedWidthM != null && Number.isFinite(recordedWidthM) && recordedWidthM > 0)
    return { widthM: recordedWidthM, source: 'recorded', text: `recorded channel width ${trim(recordedWidthM)} m` }
  if (reading?.state === 'read' && reading.usable && reading.widthM !== null)
    return {
      widthM: reading.widthM,
      source: 'terrain',
      text: `candidate bankfull width ${trim(reading.widthM)} m read from the terrain`,
    }
  return null
}

export interface StreamWidthRatioCheckInput {
  culvert: Culvert
  channel: ChannelWidthEvidence | null
}

/**
 * The stream width ratio: channel width ÷ culvert width (barrels side by side add their widths, as
 * the protocol adds pipes at one outlet level). Stream culverts only; null for a cross-drain. A
 * screen: never a fish-passage status, which needs the protocol's other four measures in the field.
 */
export function streamWidthRatioCheck(input: StreamWidthRatioCheckInput): NaturalChannelCheckResult | null {
  const { culvert, channel } = input
  if (culvertPurposeOf(culvert) !== 'stream') return null
  const base = {
    id: 'stream-width-ratio' as const,
    label: 'Culvert is at least as wide as the channel (stream width ratio under 1.0)',
    judgedOn: `Channel width ÷ culvert width: under ${STREAM_WIDTH_RATIO.moderateFrom} low, ${STREAM_WIDTH_RATIO.moderateFrom} to below ${STREAM_WIDTH_RATIO.highFrom} moderate, ${STREAM_WIDTH_RATIO.highFrom} and up high. One of five measures of the closed-bottom protocol: a screen, not a fish-passage status`,
    locator: STREAM_WIDTH_RATIO.locator,
  }
  if (culvertShapeOf(culvert) === 'open-bottom-arch')
    return { ...base, state: 'note', result: 'Open-bottom: the closed-bottom protocol does not apply.' }
  if (!channel)
    return { ...base, state: 'not-assessed', result: 'No channel width: none recorded and none read from the terrain.' }
  const barrels = culvertBarrels(culvert)
  const culvertWidth = culvertSpanM(culvert) * barrels
  const ratio = channel.widthM / culvertWidth
  const band = constrictionBand(ratio)
  return {
    ...base,
    state: band === 'low' ? 'met' : 'not-met',
    result: `Ratio ${trim(ratio)}: ${channel.text} over culvert width ${trim(culvertWidth)} m${barrels > 1 ? ` (${barrels} barrels at one level assumed)` : ''}; ${band} (${STREAM_WIDTH_RATIO.points[band]} points).`,
  }
}
