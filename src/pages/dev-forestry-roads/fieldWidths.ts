import { distanceToLineM } from '../../lib/watershed/distanceToLine'
/**
 * Channel widths crews measured near a stream (PSCIS culvert assessments, FDIS stream sample sites),
 * and the FPPR s. 47 class each width gives. Pure: the records come from the provincial query
 * (`bcStreamData.ts`).
 *
 * A width measured on the ground is the input that tracks what was built: against 507 PSCIS
 * culverts round Prince George the installed pipe followed the crew's channel width (r 0.60), not
 * the drainage area (0.39) or a pipe sized from it by the rational method (0.15). Where a PSCIS and
 * an FDIS width were measured within 150 m of each other they gave the same width class for 96 of
 * 139 pairs (69 %); the width read from 1 m LiDAR gave the crew's class for 8 %
 * (`docs/research/lidar-water-features-2026-12-16.md`). A record is kept at its published point:
 * the nearest stream line need not be the stream it was measured on, so the reviewer picks.
 */
import type { ProvincialFieldWidth } from './provincialStreamData'
import { suggestRiparianClass, type RiparianClass } from './streamClass'
import type { Coordinate } from './types'

/** A record this close to a stream line is listed under it. */
export const FIELD_WIDTH_NEAR_M = 150

export interface NearbyFieldWidth {
  width: ProvincialFieldWidth
  /** Horizontal distance from the record's point to the stream line, m. */
  distanceM: number
  /** The class from this width: fish-bearing or in a community watershed, and neither. Null with no width. */
  classes: { ifFishOrWatershed: RiparianClass; ifNeither: RiparianClass } | null
}

export { distanceToLineM }

/** The width's class on each fish and watershed outcome, from the same rules as an entered width. */
export function classesForWidth(widthM: number | null): NearbyFieldWidth['classes'] {
  if (widthM === null || !(widthM > 0)) return null
  return suggestRiparianClass({ channelWidthM: widthM, fish: 'unresolved', communityWatershed: 'unresolved' })
    .alternatives!
}

/** The records within `nearM` of the stream line, nearest first. */
export function fieldWidthsNear(
  line: readonly Coordinate[],
  widths: readonly ProvincialFieldWidth[],
  nearM: number = FIELD_WIDTH_NEAR_M,
): NearbyFieldWidth[] {
  if (!line.length) return []
  return widths
    .map((width) => ({ width, distanceM: distanceToLineM(width.coordinate, line) }))
    .filter((w) => w.distanceM <= nearM)
    .sort((a, b) => a.distanceM - b.distanceM || a.width.id.localeCompare(b.width.id))
    .map((w) => ({ ...w, classes: classesForWidth(w.width.widthM) }))
}

export const FIELD_WIDTH_SOURCE_LABELS: Record<ProvincialFieldWidth['dataset'], string> = {
  pscis: 'PSCIS culvert assessment',
  fdis: 'FDIS stream sample site',
}

/** "PSCIS culvert assessment 2010-09-24 · 0.45 m downstream of the culvert · 38 m off the line". */
export function fieldWidthText({ width, distanceM }: NearbyFieldWidth): string {
  const what =
    width.widthM === null
      ? width.visibleChannel === false
        ? 'no visible channel'
        : 'no width recorded'
      : `${width.widthM} m${width.dataset === 'pscis' ? ' downstream of the culvert' : ''}`
  const notes = [
    width.intermittent ? 'intermittent' : '',
    width.gradientPercent !== null ? `gradient ${width.gradientPercent} %` : '',
    width.fishObserved ? 'crew saw fish' : '',
    width.locationConfident === false ? 'location not confident' : '',
  ].filter(Boolean)
  return `${FIELD_WIDTH_SOURCE_LABELS[width.dataset]}${width.measuredOn ? ` ${width.measuredOn}` : ''} · ${what} · ${Math.round(distanceM)} m off the line${notes.length ? ` · ${notes.join(', ')}` : ''}`
}
