/** What a trip comes to for a set of choices: its days, its costs and what is still missing. Pure and DOM-free. */
import type {
  CostItem,
  DayPlan,
  DecisionKind,
  Lookup,
  TripDecision,
  TripFinding,
  TripOption,
  TripOptions,
} from './model'
import { decisionApplies } from './applies'
import { inTrip } from './currency'
import { ruleCosts } from './rules'
import {
  bookingOf,
  costsForParty,
  groupsOf,
  optionKey,
  partyOf,
  priceKey,
  purchaseKey,
  sleepsOf,
  type Sharing,
} from './party'
import { driveDay } from './drives'
import { nearestArea, tripPlaces } from './places'
import { roundMoney } from './round'
import { layDays, minutesOf, type Bed, type PlacedThing } from './things'
import { withWays } from './ways'

const merged = new WeakMap<TripOptions, TripDecision[]>()
/** The decisions in the file and the ones people added, each with its added options. An edit makes a new trip. */
export function tripDecisions(trip: TripOptions): TripDecision[] {
  let decisions = merged.get(trip)
  if (!decisions) {
    decisions = [...trip.decisions, ...trip.work.decisions].map((decision) => {
      const added = trip.work.options[decision.id]
      const wanted = trip.work.needs
      const needs = decision.needs?.map((need) => {
        const amount = wanted?.[`${decision.id}/${need.id}`]
        return amount === undefined ? need : { ...need, amount }
      })
      return added || (needs && wanted)
        ? { ...decision, ...(needs ? { needs } : {}), options: [...decision.options, ...(added ?? [])] }
        : decision
    })
    merged.set(trip, decisions)
  }
  return decisions
}

export const findOption = (decision: TripDecision | undefined, id: string | undefined) =>
  decision?.options.find((option) => option.id === id)

/** What was found out about a decision: what its source or research says, then what people and agents noted since. */
export const findingsOf = (trip: TripOptions, decision: TripDecision): TripFinding[] => [
  ...(decision.findings ?? []),
  ...trip.work.notes
    .filter(({ sure, about }) => sure && about?.split('/')[0] === decision.id)
    .map(({ text, sure, url }) => ({ text, sure, url })),
]

/** The heading a cost of a decision falls under when it brings none of its own. */
export const CATEGORY: Record<DecisionKind, string> = {
  stay: 'Lodging',
  transport: 'Transport',
  activity: 'Activities',
  order: 'Other',
  other: 'Other',
}

/** Skipping an unanswered booking leaves the planner's default day and costs intact. */
export const skippedDecision = (trip: TripOptions, decision: TripDecision, chosen = trip.work.chosen) =>
  (decision.kind === 'transport' || decision.kind === 'stay') &&
  !chosen[decision.id] &&
  !!trip.work.noBooking?.includes(decision.id)

export const decisionStatus = (trip: TripOptions, decision: TripDecision) =>
  skippedDecision(trip, decision) ? 'skipped' : (trip.work.status[decision.id] ?? decision.status ?? 'open')

export { decisionApplies, minutesOf }

export interface ResolvedDay {
  index: number
  /** "YYYY-MM-DD", or '' when the trip has no start. */
  date: string
  plan: DayPlan | null
  /** The things to do on it, in order. */
  things: PlacedThing[]
  costs: CostItem[]
  total: number
}

export interface ResolvedTrip {
  chosen: Record<string, string>
  /** How many are travelling. Every amount here is for all of them. */
  party: number
  /** Who shares a room, as group sizes. */
  groups: number[]
  days: ResolvedDay[]
  /** Where each night is slept, as far as that is chosen. */
  beds: (Bed | null)[]
  /** Costs that fall on no day. */
  other: CostItem[]
  categories: { category: string; total: number }[]
  /** Everything but the reserve. */
  total: number
  paid: number
  remaining: number
  /** The part of `remaining` that is a guess, not a price somebody saw. */
  estimated: number
  reserve: number
  withReserve: number
  travelMinutes: number
  /** Decisions with nothing chosen, that these choices need. */
  undecided: string[]
  /** Bookings already made that this plan does not use. */
  unused: { decision: TripDecision; option: TripOption; paid: number }[]
}

const sum = (items: CostItem[], value: (item: CostItem) => number) => items.reduce((n, item) => n + value(item), 0)

export function tripDate(trip: Pick<TripOptions, 'startDate'>, index: number): string {
  if (!trip.startDate) return ''
  return new Date(Date.parse(trip.startDate + 'T00:00:00Z') + index * 86_400_000).toISOString().slice(0, 10)
}

const lookUp = <T>({ needs, pick, values }: Lookup<T>, key: (decision: string) => string | undefined): T | undefined =>
  values[pick[needs.map((need) => key(need) ?? '').join('|')]]

/** The paid part of an option as the file prices it, whatever is chosen elsewhere now. */
function paidFor(trip: TripOptions, decision: TripDecision, option: TripOption): number {
  const recorded = trip.work.bookings[optionKey(decision.id, option.id)]
  if (recorded) return inTrip(trip, recorded.paid, recorded)
  if (option.costs) return sum(option.costs, (item) => inTrip(trip, item.paid ?? 0, item))
  const most = trip.calendar.flatMap((day) =>
    Object.values(day.costs ?? {}).flatMap(({ needs, pick, values }) => {
      const at = needs.indexOf(decision.id)
      if (at < 0) return []
      return Object.entries(pick)
        .filter(([key]) => key.split('|')[at] === option.id)
        .map(([, index]) =>
          sum(
            values[index].filter((item) => item.decision === decision.id),
            (item) => item.paid ?? 0,
          ),
        )
    }),
  )
  return most.reduce((a, b) => Math.max(a, b), 0)
}

/** Every cost for this many people, each thing priced as a whole: an option's costs together, a purchase's together. */
function priceForParty(
  trip: TripOptions,
  items: CostItem[],
  decisions: TripDecision[],
  taken: Map<string, TripOption>,
  sharing: Sharing,
): CostItem[] {
  const things = new Map<string, CostItem[]>()
  const about = new Map<string, Parameters<typeof costsForParty>[3]>()
  const add = (key: string, item: CostItem) => {
    const list = things.get(key)
    if (list) list.push(item)
    else things.set(key, [item])
  }
  const kinds = new Map(tripDecisions(trip).map(({ id, kind }) => [id, kind]))
  const costed = new Set(items.map(({ decision }) => decision))
  for (const decision of decisions) {
    const option = taken.get(decision.id)
    if (!option) continue
    const key = optionKey(decision.id, option.id)
    const stay = decision.kind === 'stay'
    about.set(key, { key, option, stay })
    // Somebody booked or priced an option that the file lists no cost for.
    const known =
      trip.work.bookings[key] ?? trip.work.prices[key]?.[priceKey(sharing, stay ? sleepsOf(trip, option) : 1)]
    if (known && !costed.has(decision.id))
      add(key, {
        category: decision.category ?? CATEGORY[decision.kind],
        label: option.title,
        amount: 0,
        decision: decision.id,
        day: decision.day,
      })
  }
  items.forEach((item, index) => {
    const option = item.decision ? taken.get(item.decision) : undefined
    const key =
      item.decision && option ? optionKey(item.decision, option.id) : item.buy ? purchaseKey(item.buy) : `cost ${index}`
    if (item.decision && option && !about.has(key))
      about.set(key, { key, option, stay: kinds.get(item.decision) === 'stay' })
    else if (item.buy && !about.has(key)) about.set(key, { key })
    add(key, item)
  })
  return [...things].flatMap(([key, group]) => costsForParty(trip, group, sharing, about.get(key)))
}

/** Where each night is slept. */
function bedsOf(trip: TripOptions, stays: TripDecision[], taken: Map<string, TripOption>): (Bed | null)[] {
  const beds = Array<Bed | null>(trip.dayCount).fill(null)
  for (const { id, kind, day, nights = 1, area } of stays) {
    if (kind !== 'stay' || day === undefined) continue
    const option = taken.get(id)
    const at = option?.at ?? (option?.place ? tripPlaces(trip)[option.place]?.at : undefined)
    // A stay somebody added says where it is, or its place does.
    const where = option?.area ?? area ?? (at && nearestArea(trip, at))
    for (let night = day; night < Math.min(day + nights, trip.dayCount); night++)
      beds[night] = { area: where, ...(option?.place ? { place: option.place } : {}), ...(at ? { at } : {}) }
  }
  return beds
}

export function resolveTrip(trip: TripOptions, chosen: Record<string, string> = trip.work.chosen): ResolvedTrip {
  const decisions = tripDecisions(trip)
  const party = partyOf(trip)
  const groups = groupsOf(trip)
  const taken = new Map(
    decisions.flatMap((decision) => {
      const option = findOption(decision, chosen[decision.id])
      return option ? [[decision.id, option] as const] : []
    }),
  )
  // An added option has no days of its own: it borrows those of the option it is based on.
  const key = (decision: string) => {
    const option = taken.get(decision)
    return option?.basedOn ?? option?.id
  }
  // Options that carry their own costs replace what the tables say for that decision.
  const costsOf = (option: TripOption | undefined, decision: TripDecision) =>
    option?.rules
      ? ruleCosts(trip, option.rules, decision.category ?? CATEGORY[decision.kind], groups, chosen)
      : option?.costs
  const applying = decisions.filter((decision) => decisionApplies(trip, decision, chosen, party))
  const own = applying.flatMap((decision) =>
    (costsOf(taken.get(decision.id), decision) ?? []).map(
      (item): CostItem => ({
        ...item,
        decision: decision.id,
        day: item.day ?? decision.day,
      }),
    ),
  )
  const replaced = new Set(
    decisions.filter(({ id }) => taken.get(id)?.costs ?? taken.get(id)?.rules).map(({ id }) => id),
  )

  // Borrowed days may hold the cost of a decision that only matters at the option they were made for.
  const idle = new Set(decisions.filter((decision) => !applying.includes(decision)).map(({ id }) => id))
  const beds = bedsOf(trip, applying, taken)
  const everyDay = Array.from({ length: trip.dayCount }, (_, day) => day)
  const plans = everyDay.map((day) => {
    const plan = trip.calendar[day]?.plan
    return (plan && lookUp(plan, key)) ?? null
  })
  const costs = everyDay.flatMap((day) =>
    Object.values(trip.calendar[day]?.costs ?? {})
      .flatMap((lookup) => lookUp(lookup, key) ?? [])
      .filter((item) => !(item.decision && (replaced.has(item.decision) || idle.has(item.decision))))
      .map((item): CostItem => ({ ...item, day })),
  )
  const filed = new Set(
    [...plans.flatMap((plan) => plan?.timeline ?? []), ...costs].flatMap(({ thing }) => thing ?? []),
  )
  const placed = layDays(
    trip,
    plans.map((plan, day) => trip.work.days[day] ?? plan ?? driveDay(trip, beds[day - 1] ?? null, beds[day])),
    costs,
    beds,
    chosen,
    filed,
  )
  const laid = { ...placed, ...withWays(trip, placed.plans, placed.costs) }
  // An extra of a thing to do is paid on the day of that thing.
  for (const { id, thing } of applying) {
    const day = thing ? laid.things.findIndex((things) => things.some((item) => item.id === thing)) : -1
    if (day >= 0) for (const item of own) if (item.decision === id) item.day = day
  }
  const listed = everyDay.flatMap((day) => [
    ...laid.costs.filter((item) => item.day === day),
    ...own.filter((item) => item.day === day),
  ])
  const priced = priceForParty(
    trip,
    [...listed, ...own.filter((item) => item.day === undefined || item.day >= trip.dayCount)],
    applying,
    taken,
    groups,
  )

  const byDay = new Map<number | undefined, CostItem[]>()
  for (const item of priced) {
    const list = byDay.get(item.day)
    if (list) list.push(item)
    else byDay.set(item.day, [item])
  }
  const days = Array.from({ length: trip.dayCount }, (_, index): ResolvedDay => {
    const costs = byDay.get(index) ?? []
    return {
      index,
      date: tripDate(trip, index),
      plan: laid.plans[index],
      things: laid.things[index],
      costs,
      total: sum(costs, (item) => item.amount),
    }
  })
  const other = priced.filter((item) => item.day === undefined || item.day >= trip.dayCount)
  const all = [...days.flatMap((day) => day.costs), ...other]
  const categories = new Map<string, number>()
  for (const item of all) categories.set(item.category, (categories.get(item.category) ?? 0) + item.amount)
  const total = sum(all, (item) => item.amount)
  const paid = sum(all, (item) => item.paid ?? 0)
  // The file's reserve is for its own party. One somebody typed stays as typed.
  const reserve = trip.work.reserve ?? roundMoney((trip.reserve * party) / trip.party, trip.currency)
  return {
    chosen,
    party,
    groups,
    days,
    beds,
    other,
    categories: [...categories].map(([category, amount]) => ({ category, total: amount })),
    total,
    paid,
    remaining: total - paid,
    estimated: sum(all, (item) => (item.basis === 'estimate' ? item.amount - (item.paid ?? 0) : 0)),
    reserve,
    withReserve: total + reserve,
    travelMinutes: days.reduce(
      (n, day) =>
        n +
        (day.plan?.timeline ?? []).reduce(
          (m, step) => m + (step.kind === 'travel' ? minutesOf(step.to) - minutesOf(step.from) : 0),
          0,
        ),
      0,
    ),
    undecided: applying
      .filter(
        (decision) => decision.options.length && !taken.has(decision.id) && !skippedDecision(trip, decision, chosen),
      )
      .map(({ id }) => id),
    unused: decisions.flatMap((decision) =>
      decision.options
        .filter((option) => taken.get(decision.id)?.id !== option.id && bookingOf(trip, decision.id, option))
        .map((option) => ({ decision, option, paid: paidFor(trip, decision, option) })),
    ),
  }
}

export interface OptionPrice {
  option: TripOption
  chosen: boolean
  /** What this decision itself costs with the option taken. */
  own: number
  paid: number
  /** Part of what is left to pay of it is a guess. */
  estimate: boolean
  /** The whole trip with it, everything else as chosen, and the difference to the plan now. */
  total: number
  change: number
  travelMinutes: number
  travelChange: number
}

/** Every option of a decision, each worked through the whole trip. */
export function compareOptions(
  trip: TripOptions,
  decision: TripDecision,
  chosen: Record<string, string> = trip.work.chosen,
): OptionPrice[] {
  const now = resolveTrip(trip, chosen)
  return decision.options.map((option): OptionPrice => {
    const with_ = resolveTrip(trip, { ...chosen, [decision.id]: option.id })
    const own = [...with_.days.flatMap((day) => day.costs), ...with_.other].filter(
      (item) =>
        item.decision === decision.id || (!!decision.purchase && !item.decision && item.buy === decision.purchase),
    )
    return {
      option,
      chosen: chosen[decision.id] === option.id,
      own: sum(own, (item) => item.amount),
      paid: sum(own, (item) => item.paid ?? 0),
      estimate: own.some((item) => item.basis === 'estimate' && item.amount > (item.paid ?? 0)),
      total: with_.total,
      change: with_.total - now.total,
      travelMinutes: with_.travelMinutes,
      travelChange: with_.travelMinutes - now.travelMinutes,
    }
  })
}

export interface TripDeadline {
  date: string
  label: string
  decision: string
}

/** Dates to act by, soonest first: a chosen option's free cancellation and what a decision names itself. */
export function tripDeadlines(trip: TripOptions, chosen: Record<string, string> = trip.work.chosen): TripDeadline[] {
  return tripDecisions(trip)
    .flatMap((decision): TripDeadline[] => {
      if (skippedDecision(trip, decision, chosen)) return []
      const option = findOption(decision, chosen[decision.id])
      const named = (decision.deadlines ?? []).map((deadline) => ({ ...deadline, decision: decision.id }))
      return option?.freeUntil && !named.some(({ date }) => date === option.freeUntil)
        ? [
            ...named,
            { date: option.freeUntil, label: `Last free cancellation: ${option.title}`, decision: decision.id },
          ]
        : named
    })
    .sort((a, b) => a.date.localeCompare(b.date))
}

/** The options that differ between two sets of choices, for saying what a preset would change. */
export function choiceChanges(trip: TripOptions, from: Record<string, string>, to: Record<string, string>) {
  return tripDecisions(trip).flatMap((decision) => {
    const [before, after] = [from, to].map((chosen) => findOption(decision, chosen[decision.id]))
    return before?.id === after?.id ? [] : [{ decision, before, after }]
  })
}
