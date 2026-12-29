import type { Reason, Verdict } from '@/lib/sidewalks/travellers'
import { FINDINGS, type Finding, type Piece, type Walk } from '@/lib/sidewalks/types'

export const VERDICT_LOOK: Record<Verdict, { label: string; color: string; width: number }> = {
  barrier: { label: 'Barrier', color: '#b2182b', width: 5 },
  harder: { label: 'Harder', color: '#e69f00', width: 3.5 },
  unknown: { label: 'Not measured', color: '#7c3aed', width: 3.5 },
  clear: { label: 'Slope and width OK', color: '#2166ac', width: 1.8 },
}
export const GAP_COLOR = '#111827'
export const STOP_COLOR = '#cc79a7'
export const STEPS_COLOR = '#0891b2'
export const CURB_COLORS = { lowered: '#2166ac', raised: '#b2182b', unknown: '#9ca3af' }

export const FINDING_LOOK: Record<Finding, { label: string; color: string }> = {
  noRamp: { label: 'No curb ramp', color: '#d55e00' },
  poorRamp: { label: 'Curb ramp below standard', color: '#f0a35e' },
  crossSlope: { label: 'Over 5% slope across the path', color: '#009e73' },
  blocked: { label: 'Pole, sign or hydrant in the way', color: '#56b4e9' },
  urgent: { label: 'Trip, gap or sudden slope', color: '#8c510a' },
  missing: { label: 'Piece of sidewalk missing', color: '#f0e442' },
}

export const gradeText = (grade: number | null) => (grade === null ? 'Not measured' : `${grade.toFixed(1)}%`)
export const widthText = (width: number | null) => (width === null ? 'Not recorded' : `${width} m`)

/** What the survey noted on a piece of path, in a few words. */
export const surveyText = (found: Finding[], walk: Walk) =>
  found.length
    ? FINDINGS.flatMap((kind) => {
        const count = found.filter((one) => one === kind).length
        return count ? [`${FINDING_LOOK[kind].label}${count > 1 ? ` (${count})` : ''}`] : []
      }).join('; ')
    : walk.surveyed
      ? 'None of these noted'
      : 'Not surveyed'

/** What was found, in a few words. */
export const reasonText = (reason: Reason | undefined, piece: Piece, walk: Walk) =>
  ({
    grade: `${gradeText(piece.grade)} slope`,
    width: `${widthText(walk.width)} wide`,
    steep: 'Over 20%: steps, or a bank beside the path',
    bridge: 'On a bridge',
    gap: 'No ground measured',
    nowidth: 'Width not recorded',
    none: 'Within the limits for slope and width',
  })[reason ?? 'none']
