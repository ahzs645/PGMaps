/**
 * Likely bridge or culvert at a stream crossing: the rules bcfishpass uses to call a modelled road
 * crossing an open-bottom structure (`modelled_stream_crossings`, Simon Norris, Apache-2.0; its
 * `08_identify_open_bottom_structures.sql`), written here from their description. A crossing is a
 * likely bridge when any of these holds, otherwise a likely culvert:
 *
 * - the stream is order 6 or more;
 * - the FWA maps it as a construction line through a double-line river or a lake (edge types 1200,
 *   1250, 1300, 1350, 1400, 1450, 1475: the FWA user guide's table 2), unless the line's waterbody is
 *   known and is a lake, wetland or man-made waterbody under `SMALL_WATERBODY_HA` (a pond: a road
 *   crossing one needs a culvert or goes round it; added here, not bcfishpass's);
 * - a recorded bridge is near: a Ministry of Transportation bridge within 15 m, a PSCIS crossing
 *   assessed as open-bottom within 15 m (bcfishpass measures 15 m along the stream; here, straight),
 *   a Digital Road Atlas road within 15 m whose structure code bcfishpass reads as a bridge, or a
 *   railway bridge within 10 m (the federal railway network's structure lines).
 *
 * A planning label for the reviewer, as bcfishpass uses it to flag crossings that are not barriers:
 * it never places a structure, sizes one or changes a culvert. bcfishpass's manual fixes (crossings
 * its maintainers retyped by hand) are not rules: its crossings snapshot carries them. Pure.
 */

import { areaText } from './fwaCrossing'

export const LIKELY_BRIDGE_ORDER = 6
export const DOUBLE_LINE_EDGE_TYPES: readonly number[] = [1200, 1250, 1300, 1350, 1400, 1450, 1475]
/** Road atlas structure codes bcfishpass reads as an open-bottom structure. */
export const BRIDGE_STRUCTURE_CODES: readonly string[] = ['B', 'C', 'E', 'F', 'O', 'R', 'V']
export const RECORDED_STRUCTURE_NEAR_M = 15
export const RAIL_BRIDGE_NEAR_M = 10
/** Lakes, wetlands and man-made waterbodies under this are ponds: the edge-type rule is not applied. */
export const SMALL_WATERBODY_HA = 1

/** The FWA waterbody a stream's line runs through at the crossing (`WATERBODY_KEY`). */
export interface CrossingWaterbody {
  key: number
  kind: 'lake' | 'wetland' | 'man-made waterbody' | 'river'
  /** Summed over the waterbody's polygons. */
  areaHa: number
}

export const CROSSING_STRUCTURE_SOURCE =
  'Rules after bcfishpass’s modelled stream crossings (Simon Norris, Apache-2.0), rewritten here.'

export type NearbyStructureSource = 'mot' | 'pscis' | 'road-atlas' | 'rail'

export interface NearbyStructure {
  source: NearbyStructureSource
  /** What the record says it is: `BRIDGE`, `OBS`, `CBS`, a road atlas structure code. */
  code: string
  /** Its status where the record has one (`OPEN/IN USE`, `REPLACED`). */
  status: string | null
  /** PSCIS: the crossing's subtype (`BRIDGE`, `WOODBOX`, `ROUND` …). */
  subtype?: string | null
  distanceM: number
  /** The record's own id, for the source link. */
  id: string
}

export interface StructureSuggestion {
  kind: 'bridge' | 'culvert'
  /** Why it is a likely bridge; empty for a likely culvert. */
  reasons: string[]
  /** Recorded structures near the crossing that are not bridges (a PSCIS culvert), for the reviewer. */
  others: string[]
  /** A rule left out and why (a pond under `SMALL_WATERBODY_HA`). */
  notes: string[]
}

const SOURCE_LABEL: Record<NearbyStructureSource, string> = {
  mot: 'Ministry of Transportation structure',
  pscis: 'PSCIS crossing',
  'road-atlas': 'Digital Road Atlas road',
  rail: 'Railway structure',
}

/** True when a record is a bridge by bcfishpass's reading of its source. */
export function isRecordedBridge(s: NearbyStructure): boolean {
  if (s.source === 'rail') return /^bridge$/i.test(s.code) && s.distanceM <= RAIL_BRIDGE_NEAR_M
  if (s.distanceM > RECORDED_STRUCTURE_NEAR_M) return false
  if (s.source === 'mot') return s.code === 'BRIDGE' && (s.status === null || /OPEN|IN USE/.test(s.status))
  if (s.source === 'pscis') return s.code === 'OBS'
  return BRIDGE_STRUCTURE_CODES.includes(s.code)
}

function structureText(s: NearbyStructure): string {
  const what =
    s.source === 'mot' || s.source === 'rail'
      ? s.code.toLowerCase()
      : s.source === 'pscis'
        ? `assessed as ${s.code === 'OBS' ? 'open-bottom' : s.code === 'CBS' ? 'closed-bottom' : s.code}${s.subtype ? ` (${s.subtype.toLowerCase()})` : ''}`
        : `structure code ${s.code}${BRIDGE_STRUCTURE_CODES.includes(s.code) ? ', one bcfishpass reads as a bridge' : ''}`
  return `${SOURCE_LABEL[s.source]} ${s.id} · ${Math.round(s.distanceM)} m away, ${what}`
}

export function suggestCrossingStructure(input: {
  streamOrder: number | null
  edgeType: number | null
  nearby: readonly NearbyStructure[]
  /** The waterbody at the crossing when the edge type is one of `DOUBLE_LINE_EDGE_TYPES`; null unknown. */
  waterbody?: CrossingWaterbody | null
}): StructureSuggestion {
  const reasons: string[] = []
  const notes: string[] = []
  if (input.streamOrder !== null && input.streamOrder >= LIKELY_BRIDGE_ORDER)
    reasons.push(`Stream order ${input.streamOrder} (${LIKELY_BRIDGE_ORDER} or more).`)
  const w = input.waterbody ?? null
  if (input.edgeType !== null && DOUBLE_LINE_EDGE_TYPES.includes(input.edgeType)) {
    const ha = w ? waterbodyArea(w.areaHa) : ''
    if (w && w.kind !== 'river' && w.areaHa < SMALL_WATERBODY_HA)
      notes.push(
        `This ${ha} ${w.kind} counts as a pond (under ${SMALL_WATERBODY_HA} ha), so it doesn’t trigger the bridge rule.`,
      )
    else
      reasons.push(
        w
          ? `Mapped through a ${ha} ${w.kind === 'river' ? 'double-line river' : w.kind} (FWA edge type ${input.edgeType}).`
          : `Mapped through a double-line river or a lake (FWA edge type ${input.edgeType}).`,
      )
  }
  const near = [...input.nearby].sort((a, b) => a.distanceM - b.distanceM)
  for (const s of near) if (isRecordedBridge(s)) reasons.push(`${structureText(s)}.`)
  const others = near
    .filter((s) => s.distanceM <= RECORDED_STRUCTURE_NEAR_M && !isRecordedBridge(s))
    .map((s) => `${structureText(s)}.`)
  return { kind: reasons.length ? 'bridge' : 'culvert', reasons, others, notes }
}

/** Keep rounding from making a pond look like it meets the 1 ha cutoff. */
function waterbodyArea(ha: number): string {
  if (ha >= 1) return areaText(ha)
  if (ha < 0.01) return '<0.01 ha'
  const rounded = ha.toFixed(2)
  return rounded === '1.00' ? '<1 ha' : `${rounded} ha`
}
