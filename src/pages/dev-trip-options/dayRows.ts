/** A day as few rows: each stop, and one row for getting to the next whatever that takes. Pure. */
import type { DayPlan, TimelineStep, TripOptions } from '@/lib/tripOptions/model'
import { tripJourneys } from '@/lib/tripOptions/places'
import { minutesOf } from '@/lib/tripOptions/resolve'

export type DayRow =
  /** `until` when nothing starts as it ends. */
  | { kind: 'step'; step: TimelineStep; until?: string }
  | {
      kind: 'way'
      journey: number
      steps: TimelineStep[]
      /** The one the day was planned with, when another was taken. */
      planned?: number
    }

/**
 * Travel hours that follow each other are one way when exactly one journey is under way in them. In a day written by
 * hand they may be none or several, and then each hour keeps its own row.
 */
export function dayRows(trip: TripOptions, { timeline, journeys = [] }: DayPlan): DayRow[] {
  const rows: DayRow[] = []
  for (let index = 0; index < timeline.length; ) {
    let end = index
    while (timeline[end]?.kind === 'travel') end++
    const steps = timeline.slice(index, end)
    if (steps.length) {
      const [from, to] = [minutesOf(steps[0].from), minutesOf(steps[steps.length - 1].to)]
      const under = journeys.filter(({ journey, depart }) => {
        const leaves = minutesOf(depart)
        return leaves < to && leaves + (tripJourneys(trip)[journey]?.minutes ?? 0) > from
      })
      if (under.length === 1) {
        const [{ journey, planned }] = under
        rows.push({ kind: 'way', journey, steps, ...(planned === undefined ? {} : { planned }) })
        index = end
        continue
      }
    }
    for (const step of steps.length ? steps : [timeline[index]]) {
      index++
      rows.push({ kind: 'step', step, ...(timeline[index]?.from === step.to ? {} : { until: step.to }) })
    }
  }
  return rows
}
