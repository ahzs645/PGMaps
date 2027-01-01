/**
 * Another way to get somewhere, taken in place of the one a day was planned with. Its hours, its lines and its fares
 * follow, and what comes next starts when you get there. Pure and DOM-free.
 */
import { edited, type Author } from './edits'
import type { CostItem, DayPlan, TripJourney, TripOptions } from './model'
import { tripJourneys, wayName } from './places'
import { minutesOf } from './things'

const two = (number: number) => String(number).padStart(2, '0')
const clock = (minutes: number) => `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`
export const wayKey = ({ from, to }: Pick<TripJourney, 'from' | 'to'>) => `${from}/${to}`

/** Where the way taken instead of a planned one is in `tripJourneys`, or undefined when that one stands. */
function insteadOf(trip: TripOptions, planned: number): number | undefined {
  const journeys = tripJourneys(trip)
  const id = journeys[planned] && trip.work.ways?.[wayKey(journeys[planned])]
  if (!id) return undefined
  const index = journeys.findIndex((other) => other.id === id && wayKey(other) === wayKey(journeys[planned]))
  return index < 0 || index === planned ? undefined : index
}

/** The days with the ways taken. Hours written by hand that do not show the journey stay as they are. */
export function withWays(
  trip: TripOptions,
  plans: (DayPlan | null)[],
  costs: CostItem[],
): { plans: (DayPlan | null)[]; costs: CostItem[] } {
  if (!trip.work.ways) return { plans, costs }
  const journeys = tripJourneys(trip)
  let paid = costs
  const days = plans.map((plan, day) => {
    let next = plan
    for (const [at, leg] of (plan?.journeys ?? []).entries()) {
      const index = insteadOf(trip, leg.journey)
      if (!next || index === undefined) continue
      const [old, way] = [journeys[leg.journey], journeys[index]]
      const leaves = minutesOf(leg.depart)
      const [was, arrives] = [leaves + old.minutes, leaves + way.minutes]
      const under = ({ kind, from, to }: DayPlan['timeline'][number]) =>
        kind === 'travel' && minutesOf(from) >= leaves && minutesOf(to) <= was
      const first = next.timeline.findIndex(under)
      if (first < 0 || arrives >= 24 * 60) continue
      const { thing } = next.timeline[first]
      const timeline = next.timeline.flatMap((step, position) => {
        if (position === first)
          return [
            {
              from: leg.depart,
              to: clock(arrives),
              kind: 'travel' as const,
              label: `${wayName(way)} to ${trip.places[way.to]?.name ?? trip.work.places[way.to]?.name ?? way.to}`,
              ...(thing ? { thing } : {}),
            },
          ]
        if (under(step)) return []
        return [minutesOf(step.from) === was && minutesOf(step.to) > arrives ? { ...step, from: clock(arrives) } : step]
      })
      next = {
        ...next,
        timeline,
        journeys: next.journeys?.map((other, position) =>
          position === at ? { ...other, journey: index, planned: leg.journey } : other,
        ),
      }
      const gone = new Set(way.replaces)
      const replaced = paid.filter((item) => item.day === day && gone.has(item.label))
      if (replaced.length)
        paid = [
          ...paid.filter((item) => !replaced.includes(item)),
          ...(way.costs ?? []).map((item) => ({
            ...item,
            day,
            ...(replaced[0].thing ? { thing: replaced[0].thing } : {}),
          })),
        ]
    }
    return next
  })
  return { plans: days, costs: paid }
}

/** Takes a way wherever the plan goes between its two places, or with null the way it was planned. */
export function takeWay(
  trip: TripOptions,
  between: Pick<TripJourney, 'from' | 'to'>,
  id: string | null,
  author: Author,
) {
  const key = wayKey(between)
  const way = tripJourneys(trip).find((journey) => journey.id === id && wayKey(journey) === key)
  if (id !== null && !way) throw Error('No such way between these two places.')
  if ((trip.work.ways?.[key] ?? null) === id) return trip
  const others = Object.entries(trip.work.ways ?? {}).filter(([other]) => other !== key)
  const ways = Object.fromEntries(id === null ? others : [...others, [key, id]])
  const name = trip.places[between.to]?.name ?? trip.work.places[between.to]?.name ?? between.to
  return edited(
    trip,
    { ways: Object.keys(ways).length ? ways : undefined },
    author,
    `To ${name}: ${way ? wayName(way) : 'the way it was planned'}`,
  )
}
