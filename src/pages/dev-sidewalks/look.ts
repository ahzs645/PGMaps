import type { Reason, Verdict } from '@/lib/sidewalks/travellers'
import type { Piece, Walk } from '@/lib/sidewalks/types'

export const VERDICT_LOOK: Record<Verdict, { label: string; color: string; width: number }> = {
  barrier: { label: 'Barrier', color: '#b2182b', width: 5 },
  harder: { label: 'Harder', color: '#e69f00', width: 3.5 },
  unknown: { label: 'Not measured', color: '#7c3aed', width: 3.5 },
  clear: { label: 'Nothing against it', color: '#2166ac', width: 1.8 },
}
export const GAP_COLOR = '#111827'
export const STOP_COLOR = '#cc79a7'
export const STEPS_COLOR = '#0891b2'
export const KERB_COLORS = { lowered: '#2166ac', raised: '#b2182b', unknown: '#9ca3af' }

export const gradeText = (grade: number | null) => (grade === null ? 'Not measured' : `${grade.toFixed(1)}%`)
export const widthText = (width: number | null) => (width === null ? 'Not recorded' : `${width} m`)

/** What was found, in a few words. */
export const reasonText = (reason: Reason | undefined, piece: Piece, walk: Walk) =>
  ({
    grade: `${gradeText(piece.grade)} slope`,
    width: `${widthText(walk.width)} wide`,
    steep: 'Over 20%: steps, or a bank beside the path',
    bridge: 'On a bridge',
    gap: 'No ground measured',
    nowidth: 'Width not recorded',
    none: 'Nothing recorded against it',
  })[reason ?? 'none']
