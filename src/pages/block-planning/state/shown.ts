/**
 * The schedule and year on the map. `shownChoiceAtom` is what the reviewer last picked;
 * `shownAtom` is what is shown, the pick checked against the plan as it stands (a removed schedule
 * falls back to the review schedule, a year outside the periods to the first), and changes only
 * when the schedule or year does.
 */
import { Atom } from 'effect/reactivity'
import { periodYears, type Plan } from '../plan'
import { planAtom } from './plan'

export interface Shown {
  schedule: string
  year: number
}

/** The plan's own starting choice, as a page opening it shows. */
export const shownFor = (plan: Plan): Shown => ({ schedule: plan.reviewSchedule, year: plan.area.startYear })

export const shownChoiceAtom = Atom.make<Shown>({ schedule: '', year: 0 }).pipe(
  Atom.keepAlive,
  Atom.withLabel('block-planning:shown-choice'),
)

export const shownAtom = Atom.make((get): Shown => {
  const plan = get(planAtom)
  const choice = get(shownChoiceAtom)
  const years = periodYears(plan.area.startYear)
  return {
    schedule: plan.schedules.some((s) => s.id === choice.schedule) ? choice.schedule : plan.reviewSchedule,
    year: years.includes(choice.year) ? choice.year : years[0],
  }
}).pipe(
  Atom.withEquality((a: Shown, b: Shown) => a.schedule === b.schedule && a.year === b.year),
  Atom.withLabel('block-planning:shown'),
)
