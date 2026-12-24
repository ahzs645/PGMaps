import { directionOf } from '@/lib/drillholes/checks'
import type { PlacedHole } from '@/lib/drillholes/geometry'
import { classLabels, gradeClass, NOT_ASSAYED, NOT_DETECTED, samplesOf } from '@/lib/drillholes/grades'
import { uncovered, withGrades, withoutOverlaps } from '@/lib/drillholes/intervals'
import { GROUPS, METALS } from '@/lib/drillholes/sites'
import type { Bar } from './holesScene'

/** What the 3D holes show: rock as colour, a metal (its index in `METALS`) as colour, or rock as colour and the metal as width. */
export interface Paint {
  rock: boolean
  metal: number | null
}
export const ROCK: Paint = { rock: true, metal: null }

export const NO_RESULT = '#94a3b8'
/** Not detected, then five classes of rising grade: one hue, further from the background as it rises. */
const GRADE_COLORS = {
  light: ['#cbd5e1', '#f0a27c', '#e57648', '#c94f22', '#983312', '#641c06'],
  dark: ['#475569', '#8a3a1c', '#b8502a', '#e0733f', '#f5a177', '#ffd6bf'],
} as const
export type Theme = keyof typeof GRADE_COLORS

/** With rock and grade together: how thick a stretch is, not assayed and then by grade class. */
const NO_GRADE_WIDTH = 0.45
const GRADE_WIDTHS = [0.7, 1, 1.5, 2.1, 2.8, 3.6]

export function barsOf(
  { log, assays }: PlacedHole,
  { rock, metal }: Paint,
  theme: Theme,
  rocks: readonly string[],
): Bar[] {
  if (metal === null) return log.map(({ from, to, group }) => ({ from, to, color: rocks[group] }))
  const samples = samplesOf(assays, metal)
  if (rock)
    return withGrades(log, samples).map(({ from, to, span, value }) => ({
      from,
      to,
      color: span ? rocks[span.group] : NO_RESULT,
      width: value === null ? NO_GRADE_WIDTH : GRADE_WIDTHS[gradeClass(metal, value)],
    }))
  return withoutOverlaps(samples).map(({ from, to, value }) => ({
    from,
    to,
    color: GRADE_COLORS[theme][gradeClass(metal, value)],
  }))
}

/** One line of the 3D view's key. */
export interface Key {
  label: string
  /** None for a line that says how thick or broken a hole is, in the text's own colour. */
  color?: string
  /** The rock group a person can recolour. */
  group?: number
  /** Height of the sample line, in pixels. */
  thick?: number
  dashed?: boolean
}

/** Only what these holes have. */
export function keysOf(
  holes: readonly PlacedHole[],
  { rock, metal }: Paint,
  theme: Theme,
  rocks: readonly string[],
): Key[] {
  const keys: Key[] = []
  if (rock) {
    const present = new Set(holes.flatMap(({ log }) => log.map(({ group }) => group)))
    GROUPS.forEach(({ label }, group) => {
      if (present.has(group)) keys.push({ label, color: rocks[group], group })
    })
    if (metal === null && holes.some(({ log, length }) => uncovered(log, length, 1).length))
      keys.push({ label: 'Not logged', color: NO_RESULT, thick: 2 })
  }
  if (metal !== null) {
    const samples = holes.map(({ assays, length }) => ({ length, found: samplesOf(assays, metal) }))
    const present = new Set(samples.flatMap(({ found }) => found.map(({ value }) => gradeClass(metal, value))))
    const missing = samples.some(({ length, found }) => uncovered(found, length, 1).length)
    const labels = [NOT_DETECTED, ...classLabels(metal)]
    const classes = labels.map((_, index) => index).filter((index) => present.has(index))
    if (rock) {
      // Thickness reads as less to more: the ends say it, and the log beside it has the figures.
      const ends = [...new Set([classes[0], classes.at(-1)])].filter((index) => index !== undefined)
      for (const index of ends)
        keys.push({
          label: `${METALS[metal].label}: ${labels[index].toLowerCase()}`,
          thick: Math.round(2 + GRADE_WIDTHS[index] * 3),
        })
      if (missing) keys.push({ label: NOT_ASSAYED, thick: 1 })
    } else {
      if (missing) keys.push({ label: NOT_ASSAYED, color: NO_RESULT, thick: 2 })
      for (const index of classes) keys.push({ label: labels[index], color: GRADE_COLORS[theme][index] })
    }
  }
  const sure = new Set(holes.map(({ site }) => directionOf(site).sure))
  if (sure.has(true)) keys.push({ label: 'Direction recorded', thick: 4 })
  if (sure.has(false)) keys.push({ label: 'Direction partly an estimate', thick: 4, dashed: true })
  return keys
}

/** Every grade class, for the map: its holes cover the province, so all are there. */
export const gradeLegend = (metal: number, theme: Theme) => [
  { label: NOT_ASSAYED, color: NO_RESULT },
  ...[NOT_DETECTED, ...classLabels(metal)].map((label, index) => ({ label, color: GRADE_COLORS[theme][index] })),
]

/** A grade's colour, or null below the class an estimate is shown from. */
export const estimateColor = (metal: number, theme: Theme, from: number) => (grade: number) => {
  const group = gradeClass(metal, grade)
  return group >= from ? GRADE_COLORS[theme][group] : null
}

export const gradeColor = (metal: number, theme: Theme, grade: number) => GRADE_COLORS[theme][gradeClass(metal, grade)]
export const gradeColors = (theme: Theme) => GRADE_COLORS[theme]
