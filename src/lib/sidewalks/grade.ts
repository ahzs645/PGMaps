/** The grades, in percent, a path is cut into pieces at. Every traveller's limit is one of them. */
export const GRADE_CUTS = [5, 8.33, 12.5] as const
/** Ground steeper than this is steps, a wall or a bank beside the path: something to look at, not a grade. */
export const TOO_STEEP = 20
/** Metres a grade has to last to count. */
export const LASTING = 12

/** Why a stretch has no grade: a bridge, where the ground is below the path, ground too steep to be a path, or no data. */
export type Unmeasured = 'bridge' | 'steep' | 'gap'

export type GradePiece = { from: number; to: number; grade: number | null; why?: Unmeasured }

const classOf = (grade: number) => GRADE_CUTS.filter((cut) => grade > cut).length

/**
 * Cuts a path into pieces of about one steepness, from ground heights a metre apart. A place's grade is the
 * steepest `LASTING`-metre stretch over it, so a short bump does not count and a long climb counts all along.
 */
export function gradePieces(heights: number[], bridge: boolean[], lasting = LASTING): GradePiece[] {
  const steps = heights.length - 1
  if (steps < 1) return []
  const span = Math.min(lasting, steps)
  const grades = new Array<number>(steps).fill(0)
  const why = new Array<Unmeasured | undefined>(steps)
  const mark = (from: number, to: number, reason: Unmeasured) => {
    for (let i = Math.max(0, from); i < Math.min(steps, to); i++) why[i] ??= reason
  }
  for (let i = 0; i < steps; i++) {
    if (bridge[i] || bridge[i + 1]) mark(i, i + 1, 'bridge')
    else if (!Number.isFinite(heights[i]) || !Number.isFinite(heights[i + 1])) mark(i, i + 1, 'gap')
  }
  const windows = Array.from({ length: steps - span + 1 }, (_, i) => {
    const known = !why.slice(i, i + span).some(Boolean)
    return known ? (Math.abs(heights[i + span] - heights[i]) / span) * 100 : NaN
  })
  windows.forEach((grade, i) => grade > TOO_STEEP && mark(i, i + span, 'steep'))
  windows.forEach((grade, i) => {
    // A stretch running into one that is too steep takes some of its fall, so it says nothing of its own.
    if (!Number.isFinite(grade) || why.slice(i, i + span).some(Boolean)) return
    for (let step = i; step < i + span; step++) grades[step] = Math.max(grades[step], grade)
  })
  // Between two gaps closer than a stretch nothing was measured.
  const measured = new Array<boolean>(steps).fill(false)
  windows.forEach((grade, i) => {
    if (Number.isFinite(grade) && !why.slice(i, i + span).some(Boolean)) measured.fill(true, i, i + span)
  })
  measured.forEach((known, i) => !known && mark(i, i + 1, why[i - 1] ?? why.slice(i).find(Boolean) ?? 'gap'))

  const pieces: GradePiece[] = []
  for (let i = 0; i < steps; i++) {
    const last = pieces.at(-1)
    const grade = why[i] ? null : grades[i]
    const same =
      last && last.why === why[i] && (grade === null || (last.grade !== null && classOf(last.grade) === classOf(grade)))
    if (!same) pieces.push({ from: i, to: i + 1, grade, ...(why[i] && { why: why[i] }) })
    else {
      last.to = i + 1
      if (grade !== null) last.grade = Math.max(last.grade!, grade)
    }
  }
  return pieces
}
