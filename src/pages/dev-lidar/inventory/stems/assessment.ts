import type { TreeReview } from '../types'
import type { StemFit } from './sections'
import { diameters, type crownFit } from './diameter'

export const HD_REVIEW = 100
export const LEAN_REVIEW = 10
export const diameterSources = {
  entered: 'Entered DBH',
  section: 'Fitted section',
  species: 'BC height and reviewed species',
  crown: 'BC height and crown',
  missing: 'Withheld',
} as const
export const priorities = {
  observedTarget: 'Field concern and target',
  observed: 'Field concern',
  lean: 'Check lower-stem lean',
  ratio: 'Check high H/D',
  verify: 'Verify diameter',
  clear: 'No screen trigger',
  unknown: 'Insufficient evidence',
} as const
export type Priority = keyof typeof priorities
export const changes = {
  added: 'New trigger',
  removed: 'Jucker only',
  both: 'Both trigger',
  neither: 'Neither triggers',
  unknown: 'Not paired',
} as const
export type Change = keyof typeof changes
export const stemDefinition = {
  comparison:
    'Alternative minus Jucker in cm. Match on one candidate. Withhold outside model ranges, on clipped or unresolved crowns and on excluded trees.',
  alternative:
    'Entered DBH, then stable horizontal section at 1.3 m, reviewed-species height curve, then BC crown model. Height alone is a separate sensitivity check.',
  geometry:
    'Experimental. 1–6 m chord lean from vertical. Maximum horizontal sweep from chord. Midpoint curvature of fitted quadratic. Azimuth clockwise from grid north if displacement ≥5 cm.',
  screen:
    'Review prompts only. H/D = 100 × height_m / dbh_cm. Check H/D ≥100, lower lean >10° or observed concerns. Unchecked field signs are unknown. No safety classification or probability of failure.',
  points:
    '1.15–1.45 m inclusive. Footprint context is unassigned. Imported single-stem points are matched by the operator.',
}

interface Input {
  height: number
  area: number | null
  width: number | null
  boundary: boolean
  review: TreeReview
  factor?: number
  fit?: StemFit
  model?: typeof crownFit
}

export function assessStem({ height, area, width, boundary, review, factor = 1, fit, model }: Input) {
  const suppressed = review.status === 'excluded' || review.status === 'split' || review.status === 'merged'
  const blocked = suppressed
    ? 'Review status is ' + review.status
    : boundary
      ? 'Clipped crown'
      : !Number.isFinite(height) || height <= 0
        ? 'Invalid height'
        : ''
  const d = blocked
    ? { global: null, bc: null, heightOnly: null, reviewedSpecies: null }
    : diameters(height, area, width, factor, review.species, model)
  const entered = review.dbh_cm !== null && Number.isFinite(review.dbh_cm) && review.dbh_cm > 0 ? review.dbh_cm : null
  const direct = blocked ? null : (fit?.dbh ?? null)
  const alternative = blocked ? null : (entered ?? direct ?? d.reviewedSpecies ?? d.bc)
  const basis: keyof typeof diameterSources =
    alternative === null
      ? 'missing'
      : entered !== null
        ? 'entered'
        : direct !== null
          ? 'section'
          : d.reviewedSpecies !== null
            ? 'species'
            : 'crown'
  const source = diameterSources[basis]
  const delta = d.global === null || alternative === null ? null : alternative - d.global
  const hd = (cm: number | null) => (cm === null ? null : (100 * height) / cm)
  const globalHD = hd(d.global),
    alternativeHD = hd(alternative)
  const before = globalHD !== null && globalHD >= HD_REVIEW,
    after = alternativeHD !== null && alternativeHD >= HD_REVIEW
  const change: Change =
    delta === null ? 'unknown' : before ? (after ? 'both' : 'removed') : after ? 'added' : 'neither'
  const lean = blocked ? null : (fit?.lean ?? null)
  const observations = [
    review.recentLean && 'Recent change in lean',
    review.rootMovement && 'Root or soil movement',
    review.damage && 'Stem damage',
  ].filter(Boolean)
  const reasons: string[] = []
  let priority: Priority = 'unknown'
  // A field concern remains visible at a clipped edge. Suppressed tree identities
  // need resolution before any evidence can be attributed to an individual.
  if (!suppressed) {
    if (observations.length) {
      priority = review.target ? 'observedTarget' : 'observed'
      reasons.push(observations.join(', ') + (review.target ? ' with an exposed target' : ''))
    }
    if (lean !== null && lean > LEAN_REVIEW) {
      if (priority === 'unknown') priority = 'lean'
      reasons.push('Lower-stem lean over 10°')
    }
    const measured = entered !== null || direct !== null
    if (after && (before || measured)) {
      if (priority === 'unknown') priority = 'ratio'
      reasons.push(measured ? 'Entered or fitted H/D ≥100' : 'Both models give H/D ≥100')
    } else if ((before || after) && !measured) {
      if (priority === 'unknown') priority = 'verify'
      reasons.push(delta === null ? 'Only one usable model, H/D ≥100' : 'Models disagree at H/D 100')
    }
    if (priority === 'unknown' && alternativeHD !== null) priority = 'clear'
  }
  const withheld = blocked || (alternative === null ? 'No supported DBH source within range' : '')
  if (withheld) reasons.push(withheld)
  return {
    ...d,
    alternative,
    direct,
    source,
    basis,
    delta,
    globalHD,
    alternativeHD,
    heightHD: hd(d.heightOnly),
    change,
    priority,
    reason: reasons.join(' · ') || 'No screen trigger. Condition unknown.',
    withheld,
    lean,
    sweep: blocked ? null : (fit?.sweep ?? null),
    curvature: blocked ? null : (fit?.curvature ?? null),
    bearing: blocked ? null : (fit?.bearing ?? null),
    fit: fit ?? null,
  }
}
export type StemAssessment = ReturnType<typeof assessStem>
export function stemFields(s: StemAssessment) {
  const breast = s.fit?.sections.find((p) => p.z === 1.3)
  return {
    jucker_screen_cm: s.global,
    bc_crown_cm: s.bc,
    bc_height_cm: s.heightOnly,
    bc_species_cm: s.reviewedSpecies,
    alternative_dbh_cm: s.alternative,
    alternative_source: s.source,
    alternative_minus_jucker_cm: s.delta,
    jucker_hd: s.globalHD,
    alternative_hd: s.alternativeHD,
    bc_height_hd: s.heightHD,
    hd_change: changes[s.change],
    dbh_withheld: s.withheld,
    point_membership: s.fit?.membership ?? null,
    returns_115_145_cm: s.fit?.nearBreast ?? null,
    fitted_dbh_cm: s.direct,
    section_inliers: breast?.inliers ?? null,
    section_sectors_of_16: breast?.sectors ?? null,
    section_arc_deg: breast?.spanDeg ?? null,
    section_median_residual_mm: breast?.residualMm ?? null,
    section_check: s.fit?.dbhReason ?? null,
    axis_check: s.fit?.axisReason ?? null,
    stable_axis_levels: s.fit?.sections.filter((p) => p.z !== 1.3).length ?? null,
    lower_lean_deg: s.lean,
    lower_bearing_deg: s.bearing,
    sweep_cm: s.sweep,
    curvature_per_m: s.curvature,
    inspection: priorities[s.priority],
    inspection_reason: s.reason,
  }
}
export function stemCounts(stems: StemAssessment[]) {
  const paired = stems.filter((s) => s.delta !== null)
  const count = (test: (s: StemAssessment) => boolean) => paired.filter(test).length
  const changed = count((s) => s.change === 'added' || s.change === 'removed')
  const deltas = paired.map((s) => s.delta!).sort((a, b) => a - b)
  const n = deltas.length
  return {
    paired: n,
    changed,
    before: count((s) => s.globalHD! >= HD_REVIEW),
    after: count((s) => s.alternativeHD! >= HD_REVIEW),
    median: n ? (deltas[Math.floor(n / 2)] + deltas[Math.floor((n - 1) / 2)]) / 2 : null,
    direct: stems.filter((s) => s.direct !== null).length,
    axes: stems.filter((s) => s.lean !== null).length,
    verify: stems.filter((s) => s.priority === 'verify').length,
    inspect: stems.filter((s) => s.priority !== 'clear' && s.priority !== 'unknown').length,
  }
}
