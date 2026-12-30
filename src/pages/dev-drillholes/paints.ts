import { directionOf } from '@/lib/drillholes/checks'
import type { PlacedHole } from '@/lib/drillholes/geometry'
import {
  classLabels,
  formatGrade,
  gradeClass,
  NOT_ASSAYED,
  NOT_DETECTED,
  samplesOf,
  scaleOf,
} from '@/lib/drillholes/grades'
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
/** The model is separate from the warm grade scale used by measured intervals. */
export const ESTIMATE_COLOR = { light: '#137d8e', dark: '#5acada' }

/** With rock and grade together: how thick a stretch is, not assayed and then by grade class. */
const NO_GRADE_WIDTH = 0.45
const GRADE_WIDTHS = [0.7, 1, 1.5, 2.1, 2.8, 3.6]

export function barsOf(
  { log, assays }: PlacedHole,
  { rock, metal }: Paint,
  theme: Theme,
  rocks: readonly string[],
  /** Narrow the context and emphasise observed hits at the estimate's cut-off. */
  highlightFrom?: number,
): Bar[] {
  if (metal === null)
    return log.map(({ from, to, group }) => ({ from, to, color: rocks[group], reading: GROUPS[group].label }))
  const samples = samplesOf(assays, metal)
  if (rock)
    return withGrades(log, samples).map(({ from, to, span, value }) => ({
      from,
      to,
      color: span ? rocks[span.group] : NO_RESULT,
      reading: [span && GROUPS[span.group].label, value === null ? NOT_ASSAYED : formatGrade(metal, value)]
        .filter(Boolean)
        .join(' · '),
      width: value === null ? NO_GRADE_WIDTH : GRADE_WIDTHS[gradeClass(metal, value)],
    }))
  return withoutOverlaps(samples).map(({ from, to, value }) => ({
    from,
    to,
    reading: formatGrade(metal, value),
    color: GRADE_COLORS[theme][gradeClass(metal, value)],
    ...(highlightFrom === undefined ? {} : { width: gradeClass(metal, value) >= highlightFrom ? 2.4 : 0.6 }),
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
  /** A grade colour's lowest grade, for a scale read from left to right. */
  least?: string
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
      const measured = classes.filter((index) => index > 0)
      for (const index of classes)
        keys.push({
          label: labels[index],
          color: GRADE_COLORS[theme][index],
          least: index ? leastLabel(metal, index, index === measured[0]) : NOT_DETECTED,
        })
    }
  }
  // With every direction recorded there is nothing to tell apart.
  const sure = new Set(holes.map(({ site }) => directionOf(site).sure))
  if (sure.has(false)) {
    if (sure.has(true)) keys.push({ label: 'Direction recorded', thick: 4 })
    keys.push({ label: 'Direction partly estimated', thick: 4, dashed: true })
  }
  return keys
}

/** Where a grade class starts, short enough to stand under its colour; the first gives the unit. */
function leastLabel(metal: number, index: number, unit: boolean): string {
  const { breaks } = scaleOf(metal)
  const full = formatGrade(metal, breaks[Math.max(0, index - 2)])
  const grade = unit ? full : full.replace(' ppm', '')
  return index === 1 ? `<${grade}` : index > breaks.length ? `${grade}+` : grade
}

/** "<0.02 ppm" to "2+" as "<0.02 to 2+ ppm": the first grade carries the unit. */
export function rangeOf(grades: readonly string[]): string {
  if (grades.length === 1) return grades[0]
  const [, first, unit] = /^(\S*?)(%| ppm)?$/.exec(grades[0]) ?? []
  const last = grades[grades.length - 1]
  return `${first} to ${unit && !last.includes(unit) ? last + unit : last}`
}

/** Every grade class, for the map: its holes cover the province, so all are there. */
export const gradeLegend = (metal: number, theme: Theme) => [
  { label: NOT_ASSAYED, color: NO_RESULT },
  ...[NOT_DETECTED, ...classLabels(metal)].map((label, index) => ({ label, color: GRADE_COLORS[theme][index] })),
]

export const gradeColor = (metal: number, theme: Theme, grade: number) => GRADE_COLORS[theme][gradeClass(metal, grade)]
export const gradeColors = (theme: Theme) => GRADE_COLORS[theme]
