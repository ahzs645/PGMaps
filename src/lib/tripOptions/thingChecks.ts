/**
 * Whether the days hold together: is it open, is it near where we sleep, is there time, is something paid for that is no
 * longer in the plan. And for one thing to do, which days it could go on and what would have to leave. Pure, DOM-free.
 */
import { filedThings } from './applies'
import { inTrip } from './currency'
import { duration, money, shortDate } from './format'
import type { TripOptions, TripThing } from './model'
import { groupsOf, purchaseKey } from './party'
import { resolveTrip, tripDate, type ResolvedTrip } from './resolve'
import { roundMoney } from './round'
import { ruleCosts } from './rules'
import { bedsAround, findThing, minutesOf, tripThings, type PlacedThing } from './things'

export interface DayProblem {
  /** `stop`: it cannot work like this. `look`: worth a look. */
  level: 'stop' | 'look'
  text: string
  day?: number
  thing?: string
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const listed = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
const dayName = (trip: TripOptions, day: number) => shortDate(tripDate(trip, day)) || `day ${day + 1}`

/** What rules a day out for a thing before looking at its hours: the date, and where the trip is then. */
export function wrongDay(trip: TripOptions, now: Pick<ResolvedTrip, 'beds'>, thing: TripThing, day: number): string[] {
  const date = tripDate(trip, day)
  const problems: string[] = []
  if (date) {
    const weekday = new Date(date + 'T00:00:00Z').getUTCDay()
    if (thing.onlyDates && !thing.onlyDates.includes(date))
      problems.push(`${thing.title} is only on ${listed(thing.onlyDates.map(shortDate))}.`)
    else if (thing.closedWeekdays?.includes(weekday))
      problems.push(`${thing.title} is closed on ${listed(thing.closedWeekdays.map((n) => WEEKDAYS[n] + 's'))}.`)
    else if (thing.closedDates?.includes(date)) problems.push(`${thing.title} is closed on ${shortDate(date)}.`)
  }
  const { before, after, early, late, stop, offRoad } = bedsAround(trip, now.beds, day, thing)
  const here = [...new Set([before?.area, after?.area].flatMap((area) => area ?? []))]
  if (stop || early || late) return problems
  if (thing.onTheWay && offRoad && here.length) {
    const passing = now.beds.findIndex((_, other) => bedsAround(trip, now.beds, other, thing).stop)
    const road = [now.beds[passing - 1]?.area, now.beds[passing]?.area].flatMap((area) => area ?? []).join(' to ')
    problems.push(
      `${thing.title} is ${road ? `on the road from ${road}, not` : 'too far off the road'} from ${here.join(' to ')}.`,
    )
  } else if (thing.onTheWay && here.length)
    problems.push(`${thing.title} is a stop on the way, too far for a day out from ${listed(here)}.`)
  else if (thing.areas && here.length)
    problems.push(`${thing.title} is a day out from ${listed(thing.areas)}, and you are in ${listed(here)}.`)
  return problems
}

/** `on` names the day, where the words around it do not. */
function noRoom({ title, needs, short, stop }: PlacedThing, on = ''): string {
  const free = short?.free ?? 0
  const left = free < 30 ? 'and none is left' : `and the longest free stretch is ${duration(free)}`
  return `${title} takes ${duration(needs)} with ${stop ? 'the detour' : 'getting there and back'}, ${left}${on && ` on ${on}`}.`
}

/** Hours the file or a person set by hand are held against the opening times too. */
function shutThen(thing: TripThing, { arrive, leave }: PlacedThing): string | undefined {
  if (!arrive) return undefined
  const [from, to] = [minutesOf(arrive), minutesOf(leave)]
  if (thing.last && from > minutesOf(thing.last))
    return `${thing.title}: the last entry is ${thing.last}, not ${arrive}.`
  if (thing.close && to > minutesOf(thing.close)) return `${thing.title} closes at ${thing.close}, before ${leave}.`
  if (thing.open && to <= minutesOf(thing.open)) return `${thing.title} opens at ${thing.open}, after ${leave}.`
  return undefined
}

export function checkDays(trip: TripOptions, now: ResolvedTrip = resolveTrip(trip)): DayProblem[] {
  const problems: DayProblem[] = []
  const on = new Map<string, number[]>()
  for (const { index, things } of now.days)
    for (const placed of things) {
      on.set(placed.id, [...(on.get(placed.id) ?? []), index])
      const thing = findThing(trip, placed.id)
      const add = (text: string) => problems.push({ level: 'stop', text, day: index, thing: placed.id })
      if (thing) wrongDay(trip, now, thing, index).forEach(add)
      if (placed.short) add(noRoom(placed, dayName(trip, index)))
      else {
        const shut = thing && shutThen(thing, placed)
        if (shut) add(shut)
      }
    }
  const idle = tripThings(trip).filter(({ id }) => !on.has(id))
  const filed = idle.length ? withoutMoves(trip).days.flatMap(({ costs }) => costs) : []
  for (const thing of idle) {
    const booking = trip.work.bookings[purchaseKey(thing.id)]
    const paid = Math.max(
      !booking || booking.cancelled ? 0 : roundMoney(inTrip(trip, booking.paid, booking), trip.currency),
      filed.reduce((n, item) => n + (item.thing === thing.id ? (item.paid ?? 0) : 0), 0),
    )
    if (paid || (booking && !booking.cancelled))
      problems.push({
        level: 'stop',
        text: `${thing.title} is booked${paid ? ` and ${money(paid, trip.currency)} is paid` : ''}, but it is on no day.`,
        thing: thing.id,
      })
    else if (trip.work.wantThings.includes(thing.id))
      problems.push({ level: 'look', text: `You want to do ${thing.title}, and it is on no day yet.`, thing: thing.id })
  }
  if (filedThings(trip).size || trip.things.length)
    for (const { index, plan } of now.days)
      if (!plan?.timeline.length)
        problems.push({ level: 'look', text: `Nothing is planned on ${dayName(trip, index)}.`, day: index })
  return problems.sort(
    (a, b) => Number(a.level === 'look') - Number(b.level === 'look') || (a.day ?? 99) - (b.day ?? 99),
  )
}

/** The days as they are when nobody moved anything, for these choices. */
const withoutMoves = (trip: TripOptions) => resolveTrip({ ...trip, work: { ...trip.work, placed: {} } })
const filedDays = (trip: TripOptions) => withoutMoves(trip).days.map(({ things }) => things.map(({ id }) => id))

/** Leaves out what says no more than the file does, so a day still follows the order chosen for it. */
export function tidyPlaced(trip: TripOptions, placed: Record<string, number | null>): Record<string, number | null> {
  const filed = filedDays(trip)
  return Object.fromEntries(
    Object.entries(placed).filter(([id, day]) => {
      const days = filed.flatMap((things, index) => (things.includes(id) ? [index] : []))
      return day === null ? days.length > 0 : !(days.length === 1 && days[0] === day)
    }),
  )
}

/** Getting in for everyone travelling, without the way there. Null when nothing says what it costs. */
export function thingPrice(trip: TripOptions, { rules }: TripThing): { amount: number; estimate: boolean } | null {
  if (!rules) return null
  const costs = ruleCosts(trip, rules, 'Activities', groupsOf(trip), trip.work.chosen)
  return {
    amount: costs.reduce((n, item) => n + item.amount, 0),
    estimate: costs.some(({ basis, amount }) => basis === 'estimate' && amount > 0),
  }
}

/** The day each thing is on now, by its id. */
export const daysOfThings = (now: ResolvedTrip) =>
  new Map(now.days.flatMap(({ things, index }) => things.map(({ id }) => [id, index] as const)))

/** "09:30 to 17:00, last entry 16:30, closed Tuesdays". Empty when nothing is known. */
export function hoursWords({ open, close, last, closedWeekdays, closedDates, onlyDates }: TripThing): string {
  const late =
    close && minutesOf(close) >= 24 * 60
      ? `${close.replace(/^\d+/, (h) => String(Number(h) - 24).padStart(2, '0'))} the next day`
      : close
  return [
    open && late ? `${open} to ${late}` : open ? `from ${open}` : late && `until ${late}`,
    last && `last entry ${last}`,
    onlyDates && `only ${listed(onlyDates.map(shortDate))}`,
    closedWeekdays && `closed ${listed(closedWeekdays.map((n) => WEEKDAYS[n] + 's'))}`,
    closedDates && `closed ${listed(closedDates.map(shortDate))}`,
  ]
    .filter(Boolean)
    .join(', ')
}

export interface DayChoice {
  day: number
  /** It is on this day now. */
  here: boolean
  /** Why it cannot go here. Empty when it can, by itself or in place of others. */
  problems: string[]
  /** What makes room for it, and the day each goes to instead: null when it leaves the plan. */
  moves: { id: string; title: string; to: number | null }[]
  /** Everything this would set. */
  placed: Record<string, number | null>
  arrive?: string
  /** It is a stop on that day's drive, and the minutes it adds to it. */
  detour?: number
  /** What it does to the total. */
  change: number
}

/** Each day of the trip for one thing: whether it fits, what it would take the place of, and what that costs. */
export function dayChoices(trip: TripOptions, id: string, now: ResolvedTrip = resolveTrip(trip)): DayChoice[] {
  const thing = findThing(trip, id)
  if (!thing) return []
  const from = now.days.find(({ things }) => things.some((item) => item.id === id))?.index
  const attempt = (placed: Record<string, number | null>) =>
    resolveTrip({ ...trip, work: { ...trip.work, placed: { ...trip.work.placed, ...placed } } })
  const tight = new Set(now.days.flatMap(({ things }) => things.flatMap((item) => (item.short ? [item.id] : []))))
  /** Every one of these has room and is open where it is put, and nothing else loses its room to them. */
  const works = (plan: ResolvedTrip, ids: string[]) =>
    plan.days.every(({ things, index }) =>
      things.every((item) => {
        if (!ids.includes(item.id)) return !item.short || tight.has(item.id)
        const about = findThing(trip, item.id)
        return !item.short && (!about || !(wrongDay(trip, plan, about, index).length || shutThen(about, item)))
      }),
    )
  return now.days.map(({ index: day, things }): DayChoice => {
    const base = { day, here: day === from, moves: [], placed: { [id]: day }, change: 0 }
    const about = (plan: ResolvedTrip) => {
      const item = plan.days[day].things.find((put) => put.id === id)
      return { arrive: item?.arrive, ...(item?.stop ? { detour: item.stop.detour } : {}) }
    }
    if (day === from) return { ...base, problems: [], ...about(now) }
    const wrong = wrongDay(trip, now, thing, day)
    if (wrong.length) return { ...base, problems: wrong }
    const taken = (plan: ResolvedTrip, moves: DayChoice['moves'], placed: DayChoice['placed']): DayChoice => ({
      ...base,
      problems: [],
      moves,
      placed,
      ...about(plan),
      change: plan.total - now.total,
    })
    const alone = attempt(base.placed)
    if (works(alone, [id])) return taken(alone, [], base.placed)
    // One thing out of the way if that is enough, the shortest first, or else all of them.
    const others = [...things].sort((a, b) => a.needs - b.needs)
    for (const out of [...others.map((item) => [item]), ...(others.length > 1 ? [others] : [])]) {
      const off = { ...base.placed, ...Object.fromEntries(out.map((item) => [item.id, null])) }
      const plan = attempt(off)
      if (!works(plan, [id])) continue
      // They take the day this one leaves, when they can.
      const swap = { ...base.placed, ...Object.fromEntries(out.map((item) => [item.id, from ?? null])) }
      const swapped = from === undefined ? undefined : attempt(swap)
      const goes = swapped && works(swapped, [id, ...out.map((item) => item.id)])
      const to = goes ? (from ?? null) : null
      return taken(
        goes ? swapped : plan,
        out.map((item) => ({ id: item.id, title: item.title, to })),
        goes ? swap : off,
      )
    }
    const left = attempt({ ...base.placed, ...Object.fromEntries(others.map((item) => [item.id, null])) })
    const put = left.days[day].things.find((item) => item.id === id)
    const shut = put && !put.short && shutThen(thing, put)
    return { ...base, problems: [shut || (put ? noRoom(put) : `${thing.title} does not fit.`)] }
  })
}
