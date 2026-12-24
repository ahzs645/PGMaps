import type { PlacedHole } from '@/lib/drillholes/geometry'
import { classLabels, gradeClass, NOT_ASSAYED, NOT_DETECTED, samplesOf } from '@/lib/drillholes/grades'
import { withoutOverlaps } from '@/lib/drillholes/intervals'
import { GROUPS } from '@/lib/drillholes/sites'
import type { Bar } from './holesScene'

/** What colours the 3D holes: their rock, or one metal by its index in `METALS`. */
export type Paint = 'rock' | number

export const NO_RESULT = '#94a3b8'
/** Not detected, then five classes of rising grade: one hue, further from the background as it rises. */
const GRADE_COLORS = {
  light: ['#cbd5e1', '#f0a27c', '#e57648', '#c94f22', '#983312', '#641c06'],
  dark: ['#475569', '#8a3a1c', '#b8502a', '#e0733f', '#f5a177', '#ffd6bf'],
} as const
export type Theme = keyof typeof GRADE_COLORS

export function barsOf({ log, assays }: PlacedHole, paint: Paint, theme: Theme): Bar[] {
  if (paint === 'rock') return log.map(({ from, to, group }) => ({ from, to, color: GROUPS[group].color }))
  return withoutOverlaps(samplesOf(assays, paint)).map(({ from, to, value }) => ({
    from,
    to,
    color: GRADE_COLORS[theme][gradeClass(paint, value)],
  }))
}

export function legendOf(paint: Paint, theme: Theme): readonly { label: string; color: string }[] {
  if (paint === 'rock') return GROUPS
  return [
    { label: NOT_ASSAYED, color: NO_RESULT },
    ...[NOT_DETECTED, ...classLabels(paint)].map((label, index) => ({ label, color: GRADE_COLORS[theme][index] })),
  ]
}

/** A grade's colour, or null below the class an estimate is shown from. */
export const estimateColor = (metal: number, theme: Theme, from: number) => (grade: number) => {
  const group = gradeClass(metal, grade)
  return group >= from ? GRADE_COLORS[theme][group] : null
}

export const gradeColor = (metal: number, theme: Theme, grade: number) => GRADE_COLORS[theme][gradeClass(metal, grade)]
export const gradeColors = (theme: Theme) => GRADE_COLORS[theme]
