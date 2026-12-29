import type { Piece, Walk } from './types'

/** Worst first. */
export const VERDICTS = ['barrier', 'harder', 'unknown', 'clear'] as const
export type Verdict = (typeof VERDICTS)[number]
export type Reason = 'grade' | 'width' | 'steep' | 'bridge' | 'gap' | 'nowidth'

export type Traveller = {
  id: string
  label: string
  /** Percent, lasting 12 m. */
  grade: { harder: number; barrier: number }
  /** Metres. */
  width: { harder: number; barrier: number }
  /** Where the limits come from. */
  source: string
}

/**
 * The wheelchair limits are published ones. The other two rows are our own reading of what differs:
 * a motor or a helper's legs manage more slope, and a stroller or a walker needs less room.
 */
export const TRAVELLERS: Traveller[] = [
  {
    id: 'wheelchair',
    label: 'Manual wheelchair',
    grade: { harder: 5, barrier: 8.33 },
    width: { harder: 1.5, barrier: 1.2 },
    source: 'Published limits: 1 in 20 and 1.5 m to pass (PROWAG), 1 in 12 and 1.2 m (MATE)',
  },
  {
    id: 'powered',
    label: 'Power chair or scooter',
    grade: { harder: 8.33, barrier: 12.5 },
    width: { harder: 1.5, barrier: 1.2 },
    source: 'Widths published for wheelchairs; slopes are our assumption',
  },
  {
    id: 'pram',
    label: 'Stroller, walker or cane',
    grade: { harder: 5, barrier: 12.5 },
    width: { harder: 1.2, barrier: 0.9 },
    source: 'Our assumption',
  },
]

/** The worst thing recorded about a piece of path for a traveller, and what it is. */
export function verdictOf(
  piece: Piece,
  walk: Walk,
  { grade, width }: Traveller,
): { verdict: Verdict; reason?: Reason } {
  if (walk.width !== null && walk.width < width.barrier) return { verdict: 'barrier', reason: 'width' }
  if (piece.grade !== null && piece.grade > grade.barrier) return { verdict: 'barrier', reason: 'grade' }
  if (piece.why) return { verdict: 'unknown', reason: piece.why }
  if (walk.width === null) return { verdict: 'unknown', reason: 'nowidth' }
  if (piece.grade !== null && piece.grade > grade.harder) return { verdict: 'harder', reason: 'grade' }
  if (walk.width < width.harder) return { verdict: 'harder', reason: 'width' }
  return { verdict: 'clear' }
}

/** Metres of path by verdict. */
export function metresByVerdict(pieces: Piece[], walks: Walk[], traveller: Traveller) {
  const metres: Record<Verdict, number> = { barrier: 0, harder: 0, unknown: 0, clear: 0 }
  for (const piece of pieces) metres[verdictOf(piece, walks[piece.walk], traveller).verdict] += piece.metres
  return metres
}
