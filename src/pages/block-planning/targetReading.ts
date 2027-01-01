import type { Period } from '../forest-patches/analysis'
import { CLASS_NAMES } from './colors'
import { footprintName, type Plan } from './plan'
import { scheduleHarvests } from './fieldPlan'
import type { PlanAnalysis } from './planAnalysis'
import { fromSource, YOUNG_WINDOW_YEARS } from './baselineImport'
import { movementTowardTarget } from '../forest-patches/project'

/** What the patch graph says in words: one schedule in one year, and how the others compare. */

const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 })
/** Hectares a class is over (+) or under (−) its target share of that year's young forest. */
export const gapHa = (period: Period, index: number) => {
  const { gapPoints } = period.classes[index]
  return gapPoints === null ? null : (gapPoints * period.totalHa) / 100
}
/** A gap in words, so over and under never rest on a sign, a side or a colour alone. */
export function gapWords(value: number | null, unit = 'ha') {
  if (value === null) return 'no young forest'
  const n = Math.round(Math.abs(value))
  if (!n) return 'on target'
  return `${whole.format(n)} ${unit === 'points' && n === 1 ? 'point' : unit} ${value > 0 ? 'over' : 'under'}`
}
/** The class furthest over or under its target, or null with no young forest or everything on target. */
export function furthestClass(period: Period) {
  let found: number | null = null
  let most = 0.5
  period.classes.forEach(({ gapPoints }, i) => {
    if (gapPoints !== null && Math.abs(gapPoints) >= most) {
      most = Math.abs(gapPoints) + 1e-6
      found = i
    }
  })
  return found as number | null
}

/**
 * Whether the plan holds the whole reporting unit's young openings, which the order's targets are for. A
 * few openings round some blocks can never hold a patch over 1,000 ha, so they are not held to one.
 */
export const wholeUnit = ({ area, baseline }: Plan) =>
  Boolean(area.unit && area.baselineRead && area.baselineRead.fromYear <= area.startYear - YOUNG_WINDOW_YEARS) &&
  baseline.some((d) => fromSource(d, 'cutblocks'))

/** The schedule that cuts nothing: what the same year holds without the blocks. */
export const uncutSchedule = (plan: Plan) => plan.schedules.find((s) => !scheduleHarvests(plan, s.id).length)

/** Whether a class is closer to its target than the same year with no blocks cut (+ is closer). */
export const closerThan = (uncut: Period, period: Period, index: number) =>
  movementTowardTarget(uncut.classes[index].percent, period.classes[index].percent, period.classes[index].target)

/** A difference in hectares, in words. */
export const moreWords = (ha: number) =>
  Math.abs(ha) < 0.5 ? 'the same as' : `${whole.format(Math.abs(ha))} ha ${ha > 0 ? 'more' : 'less'} than`

export const periodIn = (result: PlanAnalysis, schedule: string, year: number) =>
  result.runs.find((r) => r.schedule === schedule)!.periods.find((p) => p.year === year)!
/** Two schedules match when every class holds the same hectares, to a tenth. */
export const samePatches = (a: Period, b: Period) =>
  Math.abs(a.totalHa - b.totalHa) < 0.05 && a.classes.every((c, i) => Math.abs(c.ha - b.classes[i].ha) < 0.05)

/** The other schedules in that year: the ones that match the one on the map, and the ones that do not. */
export function otherSchedules(plan: Plan, result: PlanAnalysis, schedule: string, year: number) {
  const shown = periodIn(result, schedule, year)
  const others = plan.schedules
    .filter((s) => s.id !== schedule)
    .map((s) => ({ id: s.id, name: s.name, period: periodIn(result, s.id, year) }))
  return {
    same: others.filter((o) => samePatches(o.period, shown)),
    different: others.filter((o) => !samePatches(o.period, shown)),
    /** Before the first cut of every schedule, they can only match. */
    uncut: !plan.schedules.some((s) => scheduleHarvests(plan, s.id).some((h) => h.year <= year)),
  }
}

/** What a change of cut years did to one year's patches: the size class that changed most, in one sentence. */
export function changeWords(before: Period, after: Period) {
  const moves = after.classes.map((c, i) => c.ha - before.classes[i].ha)
  const most = moves.reduce((best, m, i) => (Math.abs(m) > Math.abs(moves[best]) ? i : best), 0)
  if (Math.abs(moves[most]) < 0.5) return `the patches in ${after.year} stay as they were.`
  const ha = (n: number) => whole.format(n)
  return `${CLASS_NAMES[most].toLowerCase()} patches in ${after.year} go from ${ha(before.classes[most].ha)} to ${ha(after.classes[most].ha)} ha, of ${ha(after.totalHa)} ha young.`
}

/** Why a year counts no young forest. It is about what the plan holds, never a forecast. */
export function whyNoYoung(plan: Plan, schedule: string, year: number) {
  const cuts = scheduleHarvests(plan, schedule)
    .map((h) => h.year)
    .filter((y) => y <= year)
  const past = plan.baseline.map((d) => d.year).filter((y) => y <= year)
  const latest = Math.max(...cuts, ...past)
  if (!Number.isFinite(latest)) return 'Nothing in this plan is cut by then.'
  // Openings that are young but uncounted lie outside the reporting unit.
  if (year - latest <= 20) return 'The young openings are all outside the reporting unit.'
  const last = cuts.length ? `The last cut in this plan is ${Math.max(...cuts)}` : 'This schedule cuts nothing'
  return `${last}, so every opening loaded is over 20 years old by then. Nothing else is planned after this. It is not a forecast.`
}

/** The openings that make up a patch, by name. */
export const memberNames = (plan: Plan, ids: readonly string[]) => ids.map((id) => footprintName(plan, id))

/** The last year with a bar to draw, so the graph does not trail off into empty years. */
export const lastWithYoung = (periods: readonly Period[]) => periods.map((p) => p.totalHa > 0).lastIndexOf(true)
