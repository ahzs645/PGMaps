/**
 * What is booked and what is left to book, and the bill at the end: every cost by day, each paid, a price somebody saw,
 * or a guess. A stay is spread over its nights here, so a day says what that day costs. Pure and DOM-free.
 */
import { csvValue } from '../csv'
import { optionName } from './edits'
import type { CostItem, DecisionKind, TripOptions } from './model'
import {
  bookingOf,
  optionKey,
  partyOf,
  purchaseKey,
  roundMoney,
  sleepsOf,
  unitWords,
  unitsFor,
  unitsNeeded,
  type UnitsNeeded,
} from './party'
import { decisionApplies, findOption, resolveTrip, tripDate, tripDecisions, type ResolvedTrip } from './resolve'

// --- Bookings ------------------------------------------------------------------------------------

export interface BookingLine {
  /** `decision/option`, `buy/id`, or the decision alone while nothing is chosen for it. */
  key: string
  kind: DecisionKind | 'purchase'
  title: string
  decision?: string
  day?: number
  nights?: number
  /** Rooms or pods for everyone, and how many of them are not booked yet. */
  units?: UnitsNeeded
  unitsToBook?: number
  /** `part`: booked for fewer people than are travelling. `choose`: no option taken yet. */
  state: 'booked' | 'part' | 'todo' | 'choose'
  amount: number
  paid: number
  remaining: number
  estimate: boolean
  cancel?: string
  url?: string
}

const total = (items: CostItem[], value: (item: CostItem) => number) => items.reduce((n, item) => n + value(item), 0)
const costsOf = (now: ResolvedTrip) => [...now.days.flatMap((day) => day.costs), ...now.other]
const priceOf = (items: CostItem[]) => {
  const [amount, paid] = [total(items, (item) => item.amount), total(items, (item) => item.paid ?? 0)]
  return {
    amount,
    paid,
    remaining: amount - paid,
    estimate: items.some((item) => item.basis === 'estimate' && item.amount > (item.paid ?? 0)),
  }
}

/** Everything of this plan that is reserved or bought ahead, in the order it happens. */
export function tripBookings(trip: TripOptions, now: ResolvedTrip = resolveTrip(trip)): BookingLine[] {
  const costs = costsOf(now)
  const decided = tripDecisions(trip).flatMap((decision): BookingLine[] => {
    if (!decisionApplies(decision, now.chosen, now.party)) return []
    const { kind, day, nights } = decision
    const ahead = kind === 'stay' || kind === 'transport'
    const option = findOption(decision, now.chosen[decision.id])
    if (!option)
      return ahead && decision.options.length
        ? [
            {
              key: decision.id,
              kind,
              title: decision.title,
              decision: decision.id,
              day,
              nights,
              state: 'choose',
              ...priceOf([]),
            },
          ]
        : []
    const items = costs.filter((item) => item.decision === decision.id)
    const booking = bookingOf(trip, decision.id, option)
    if (!ahead && !booking && !items.some((item) => item.buy)) return []
    const units = unitsNeeded(trip, decision, option, now.party) ?? undefined
    const each = units ? sleepsOf(trip, option) : 1
    const short = booking ? unitsFor(now.party, each) - unitsFor(booking.party, each) : 0
    return [
      {
        key: optionKey(decision.id, option.id),
        kind,
        title: optionName(option),
        decision: decision.id,
        day,
        nights,
        units,
        unitsToBook: units && (booking ? Math.max(short, 0) : units.count),
        state: !booking ? 'todo' : short > 0 ? 'part' : 'booked',
        ...priceOf(items),
        cancel: option.cancel,
        url: option.links?.[0]?.url,
      },
    ]
  })
  const purchases = new Map<string, CostItem[]>()
  for (const item of costs)
    if (item.buy && !item.decision) purchases.set(item.buy, [...(purchases.get(item.buy) ?? []), item])
  const bought = [...purchases].map(([id, items]): BookingLine => {
    const key = purchaseKey(id)
    const booking = trip.work.bookings[key]
    const price = priceOf(items)
    const done = booking ? !booking.cancelled : price.amount > 0 && price.paid >= price.amount
    return {
      key,
      kind: 'purchase',
      title: items.map(({ label }) => label).join(' + '),
      day: items[0].day,
      state: !done ? 'todo' : booking && booking.party < now.party ? 'part' : 'booked',
      ...price,
      url: items[0].link,
    }
  })
  return [...decided, ...bought].sort((a, b) => (a.day ?? Infinity) - (b.day ?? Infinity))
}

// --- Receipt -------------------------------------------------------------------------------------

export type LineStatus = 'paid' | 'part' | 'seen' | 'estimate'
/** How sure an amount is, in words. */
export const STATUS_WORDS: Record<LineStatus, string> = {
  paid: 'Paid',
  part: 'Part paid',
  seen: 'Price seen',
  estimate: 'Estimate',
}

export interface ReceiptLine {
  category: string
  label: string
  /** Which night of a stay this is a share of. */
  night?: { of: number; nights: number }
  amount: number
  paid: number
  status: LineStatus
  /** What is not paid of it is a guess. */
  guess?: true
  link?: string
}
interface Sums {
  total: number
  paid: number
  /** Unpaid, at a price somebody saw. */
  seen: number
  /** Unpaid, and a guess. */
  estimated: number
}
export interface ReceiptDay extends Sums {
  /** From 0, or null for costs that fall on no day. */
  index: number | null
  date: string
  title: string
  lines: ReceiptLine[]
}
export interface Receipt extends Sums {
  currency: string
  party: number
  /** What each traveller's share comes to. */
  perPerson: number
  /** The average day, for everyone and for one. */
  perDay: number
  perPersonPerDay: number
  reserve: number
  withReserve: number
  checked?: string
  days: ReceiptDay[]
}

function sumsOf(lines: ReceiptLine[]): Sums {
  const add = (value: (line: ReceiptLine) => number) => lines.reduce((n, line) => n + value(line), 0)
  const guess = (line: ReceiptLine) => (line.guess ? line.amount - line.paid : 0)
  const [all, paid, estimated] = [add((line) => line.amount), add((line) => line.paid), add(guess)]
  return { total: all, paid, estimated, seen: all - paid - estimated }
}

export function tripReceipt(trip: TripOptions, now: ResolvedTrip = resolveTrip(trip)): Receipt {
  const round = (amount: number) => roundMoney(amount, trip.currency)
  const nights = new Map(
    tripDecisions(trip).flatMap((decision) =>
      decision.kind === 'stay' && decision.nights ? [[decision.id, decision.nights] as const] : [],
    ),
  )
  const line = (item: CostItem, night?: ReceiptLine['night']): ReceiptLine => {
    const paid = item.paid ?? 0
    const estimate = item.basis === 'estimate'
    return {
      category: item.category,
      label: item.label,
      ...(night ? { night } : {}),
      amount: item.amount,
      paid,
      status: item.amount > 0 && paid >= item.amount ? 'paid' : paid > 0 ? 'part' : estimate ? 'estimate' : 'seen',
      ...(estimate ? { guess: true } : {}),
      ...(item.link ? { link: item.link } : {}),
    }
  }
  const days: ReceiptLine[][] = now.days.map(() => [])
  const loose: ReceiptLine[] = now.other.map((item) => line(item))
  for (const item of now.days.flatMap((day) => day.costs)) {
    const day = item.day ?? 0
    const long = Math.min((item.decision && nights.get(item.decision)) || 1, trip.dayCount - day)
    if (long < 2) {
      days[day].push(line(item))
      continue
    }
    // The last night takes what rounding leaves, so the nights add up to the stay.
    const share = (value: number, n: number) =>
      n === long - 1 ? round(value - round(value / long) * (long - 1)) : round(value / long)
    for (let n = 0; n < long; n++)
      days[day + n].push(
        line({ ...item, amount: share(item.amount, n), paid: share(item.paid ?? 0, n) }, { of: n + 1, nights: long }),
      )
  }
  const list: ReceiptDay[] = days.map((lines, index) => ({
    index,
    date: tripDate(trip, index),
    title: now.days[index].plan?.title ?? '',
    lines,
    ...sumsOf(lines),
  }))
  if (loose.length) list.push({ index: null, date: '', title: 'Not on a day', lines: loose, ...sumsOf(loose) })
  const all = sumsOf(list.flatMap(({ lines }) => lines))
  return {
    ...all,
    currency: trip.currency,
    party: now.party,
    perPerson: round(all.total / now.party),
    perDay: round(all.total / trip.dayCount),
    perPersonPerDay: round(all.total / now.party / trip.dayCount),
    reserve: now.reserve,
    withReserve: all.total + now.reserve,
    checked: trip.checked,
    days: list,
  }
}

/** The receipt as a spreadsheet: a row for each line, then the totals. */
export function receiptCsv(trip: TripOptions): string {
  const receipt = tripReceipt(trip)
  const { currency } = trip
  const rows: unknown[][] = [
    ['Day', 'Date', 'Category', 'What', `Amount (${currency})`, `Paid (${currency})`, 'Status', 'Link'],
    ...receipt.days.flatMap((day) =>
      day.lines.map((line) => [
        day.index === null ? '' : day.index + 1,
        day.date,
        line.category,
        line.label + (line.night ? ` (night ${line.night.of} of ${line.night.nights})` : ''),
        line.amount,
        line.paid,
        STATUS_WORDS[line.status],
        line.link ?? '',
      ]),
    ),
    ['', '', '', `Total for ${receipt.party}`, receipt.total, receipt.paid, '', ''],
  ]
  return rows.map((row) => row.map(csvValue).join(',')).join('\r\n') + '\r\n'
}

// --- Group sizes -----------------------------------------------------------------------------------

export interface PartyPrice {
  party: number
  total: number
  perPerson: number
  perDay: number
  remaining: number
  /** Unpaid and a guess. */
  estimated: number
  /** What to sleep in, stay by stay. */
  units: { decision: string; title: string; words: string }[]
}

/** The same plan for other numbers of people. By default the sizes round the one now: one fewer to two more. */
export function comparePartySizes(trip: TripOptions, sizes?: number[]): PartyPrice[] {
  const now = partyOf(trip)
  const from = Math.max(1, now - 1)
  return (sizes ?? [from, from + 1, from + 2, from + 3]).map((party): PartyPrice => {
    const then = { ...trip, work: { ...trip.work, party } }
    const plan = resolveTrip(then)
    return {
      party,
      total: plan.total,
      perPerson: roundMoney(plan.total / party, trip.currency),
      perDay: roundMoney(plan.total / trip.dayCount, trip.currency),
      remaining: plan.remaining,
      estimated: plan.estimated,
      units: tripDecisions(then).flatMap((decision) => {
        const option = findOption(decision, plan.chosen[decision.id])
        const needed = option && decisionApplies(decision, plan.chosen, party) && unitsNeeded(then, decision, option)
        return needed ? [{ decision: decision.id, title: decision.title, words: unitWords(needed) }] : []
      }),
    }
  })
}

/** "2 rooms at 3 stays, 3 pods at 1": the stays that need the same thing said together. */
export function unitsInWords(units: PartyPrice['units']): string {
  const count = new Map<string, number>()
  for (const { words } of units) count.set(words, (count.get(words) ?? 0) + 1)
  return count.size === 1 && units.length > 1
    ? `${[...count.keys()][0]} at every stay`
    : [...count].map(([words, stays]) => `${words} at ${stays} ${stays === 1 ? 'stay' : 'stays'}`).join(', ')
}
