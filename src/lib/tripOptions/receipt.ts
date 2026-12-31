/**
 * What is booked and what is left to book, and the bill at the end: every cost by day, each paid, a price somebody saw,
 * or a guess. A stay is spread over its nights here, so a day says what that day costs. Pure and DOM-free.
 */
import { csvValue } from '../csv'
import { edited, optionName, type Author } from './edits'
import type { CostItem, DecisionKind, TripOptions } from './model'
import {
  bookingOf,
  groupsOf,
  optionKey,
  peopleIn,
  partyOf,
  purchaseKey,
  priceKey,
  shareEach,
  sharingWords,
  sleepsOf,
  withSharing,
  type Sharing,
  unitWords,
  unitsFor,
  unitsNeeded,
  type UnitsNeeded,
} from './party'
import { roundMoney } from './round'
import { shownAmount, shownCurrency } from './currency'
import { decisionApplies, findOption, resolveTrip, tripDate, tripDecisions, type ResolvedTrip } from './resolve'

// --- Bookings ------------------------------------------------------------------------------------

export interface BookingLine {
  /** `decision/option`, `buy/id`, or the decision alone while nothing is chosen for it. */
  key: string
  kind: DecisionKind | 'purchase'
  category: string
  title: string
  decision?: string
  day?: number
  /** Separately dated rides or tickets sold in one purchase. */
  parts?: { day?: number; label: string; note?: string }[]
  note?: string
  nights?: number
  /** Rooms or pods for everyone, and how many of them are not booked yet. */
  units?: UnitsNeeded
  unitsToBook?: number
  /** How many people one of it is for, which decides who carries how much of it. */
  covers: number
  /** People covered by a reservation that only covers part of this group. */
  bookedFor?: number
  /** `part`: booked for fewer people than are travelling. `choose`: no option taken yet. */
  state: 'booked' | 'part' | 'todo' | 'choose' | 'skipped'
  amount: number
  paid: number
  remaining: number
  estimate: boolean
  cancel?: string
  url?: string
}

export const stillToBook = ({ state }: Pick<BookingLine, 'state'>) =>
  state === 'choose' || state === 'todo' || state === 'part'

export const canSkipBooking = ({ state, paid }: BookingLine) => (state === 'choose' || state === 'todo') && !paid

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
  const decisions = tripDecisions(trip)
  const decided = decisions.flatMap((decision): BookingLine[] => {
    if (!decisionApplies(trip, decision, now.chosen, now.party)) return []
    const { kind, day, nights } = decision
    const category = kind === 'stay' ? 'Stays' : kind === 'transport' ? 'Transport' : (decision.category ?? 'Other')
    const ahead = kind === 'stay' || kind === 'transport'
    const option = findOption(decision, now.chosen[decision.id])
    if (!option)
      return ahead && decision.options.length
        ? [
            {
              key: decision.id,
              kind,
              category,
              title: decision.title,
              decision: decision.id,
              day,
              nights,
              state: 'choose',
              note: decision.question,
              covers: 1,
              ...priceOf([]),
            },
          ]
        : []
    const items = costs.filter((item) => item.decision === decision.id)
    const booking = bookingOf(trip, decision.id, option)
    if (!ahead && !booking && !items.some((item) => item.buy)) return []
    // Walking, or a bag the fare already includes: the answer costs nothing, so there is nothing to book.
    if (kind === 'transport' && !booking && items.length && items.every((item) => !item.amount)) return []
    const units = unitsNeeded(trip, decision, option, now.groups) ?? undefined
    const each = units ? sleepsOf(trip, option) : 1
    const short = booking ? unitsFor(now.groups, each) - (booking.units ?? unitsFor(booking.party, each)) : 0
    return [
      {
        key: optionKey(decision.id, option.id),
        kind,
        category,
        title: optionName(option),
        note: kind === 'stay' ? option.summary : undefined,
        decision: decision.id,
        day,
        nights,
        units,
        covers: units ? each : (items[0]?.covers ?? 1),
        unitsToBook: units && (booking ? Math.max(short, 0) : units.count),
        bookedFor: short > 0 ? booking?.party : undefined,
        state: !booking ? 'todo' : short > 0 ? 'part' : 'booked',
        ...priceOf(items),
        cancel: option.cancel,
        url:
          trip.work.prices[optionKey(decision.id, option.id)]?.[priceKey(now.groups, each)]?.link ??
          option.links?.[0]?.url,
      },
    ]
  })
  const purchases = new Map<string, CostItem[]>()
  for (const item of costs)
    if (item.buy && !item.decision) purchases.set(item.buy, [...(purchases.get(item.buy) ?? []), item])
  const bought = [...purchases].map(([id, items]): BookingLine => {
    const key = purchaseKey(id)
    const booking = trip.work.bookings[key]
    const choice = decisions.find((d) => d.purchase === id && decisionApplies(trip, d, now.chosen, now.party))
    const option = findOption(choice, choice && now.chosen[choice.id])
    const price = priceOf(items)
    const done = booking ? !booking.cancelled : price.amount > 0 && price.paid >= price.amount
    return {
      key,
      kind: 'purchase',
      category: items[0].category,
      title: items.map(({ label }) => label).join(' + '),
      decision: choice?.id,
      note: items.length === 1 ? items[0].note : undefined,
      parts: items.length > 1 ? items.map(({ day, label, note }) => ({ day, label, note })) : undefined,
      day: items[0].day,
      covers: items[0].covers ?? 1,
      state: !done ? 'todo' : booking && booking.party < now.party ? 'part' : 'booked',
      bookedFor: done && booking && booking.party < now.party ? booking.party : undefined,
      ...price,
      url: trip.work.prices[key]?.[priceKey(now.groups, 1)]?.link ?? items[0].link ?? option?.links?.[0]?.url,
    }
  })
  const lines = [...decided, ...bought].sort((a, b) => (a.day ?? Infinity) - (b.day ?? Infinity))
  const skipped = new Set(trip.work.noBooking)
  for (const line of lines) if (skipped.has(line.key) && canSkipBooking(line)) line.state = 'skipped'
  return lines
}

/** A reminder only. Never cancel a reservation or change what the trip costs. */
export function setBookingNeeded(trip: TripOptions, key: string, needed: boolean, author: Author) {
  const line = tripBookings(trip).find((item) => item.key === key)
  if (!line) throw Error('Choose a booking from the current plan.')
  if (line.state !== 'skipped' && !canSkipBooking(line)) throw Error('A booked or paid item cannot be skipped.')
  if ((line.state === 'skipped') === !needed) return trip
  const keys = trip.work.noBooking ?? []
  const next = needed ? keys.filter((id) => id !== key) : [...keys, key]
  return edited(
    trip,
    { noBooking: next.length ? next : undefined },
    author,
    `${needed ? 'Restored to booking list' : 'No booking needed'}: ${line.title}`,
  )
}

export interface CategoryLine {
  label: string
  amount: number
  paid: number
  status: LineStatus
  /** From 0, and none for what falls on no day. A stay has each of its nights. */
  days: number[]
  nights?: number
  link?: string
  decision?: string
  /** How many people one of it is for. */
  covers: number
}
/** What a category is made of, the dearest first. The same thing on several days is one line. */
export function categoryLines(receipt: Pick<Receipt, 'days'>, category: string): CategoryLine[] {
  const lines = new Map<string, CategoryLine & { guess: boolean }>()
  for (const { index, lines: costs } of receipt.days)
    for (const { category: of, label, amount, paid, night, guess, link, decision, covers } of costs) {
      if (of !== category || !amount) continue
      const key = JSON.stringify([label, decision, covers])
      const line = lines.get(key) ?? {
        label,
        amount: 0,
        paid: 0,
        status: 'seen',
        days: [],
        ...(night ? { nights: night.nights } : {}),
        ...(link ? { link } : {}),
        ...(decision ? { decision } : {}),
        covers,
        guess: false,
      }
      line.amount += amount
      line.paid += paid
      line.guess ||= !!guess && paid < amount
      if (index !== null && !line.days.includes(index)) line.days.push(index)
      lines.set(key, line)
    }
  return [...lines.values()]
    .map(({ guess, ...line }) => ({ ...line, status: statusOf(line.amount, line.paid, guess) }))
    .sort((one, other) => other.amount - one.amount)
}

// --- Receipt -------------------------------------------------------------------------------------

export type LineStatus = 'paid' | 'part' | 'seen' | 'estimate'
/** How sure an amount is, in words. */
export const STATUS_WORDS: Record<LineStatus, string> = {
  paid: 'Paid',
  part: 'Part paid',
  seen: 'To pay',
  estimate: 'Estimate',
}

const statusOf = (amount: number, paid: number, guess: boolean): LineStatus =>
  amount > 0 && paid >= amount ? 'paid' : paid > 0 ? 'part' : guess ? 'estimate' : 'seen'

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
  /** The decision it is the price of an answer to. */
  decision?: string
  /** How many people one of it is for, which decides who carries how much of it. */
  covers: number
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
/** What one person pays in a group of this size: their part of the group's rooms, and their own of everything else. */
export interface GroupShare {
  size: number
  /** How many such groups there are. */
  count: number
  perPerson: number
  perPersonPerDay: number
  perGroup: number
  categories: { category: string; perPerson: number }[]
  /** Day by day, in the order of the receipt's days. */
  days: number[]
}
export interface Receipt extends Sums {
  currency: string
  party: number
  /** Who shares a room, as group sizes, and what each size pays when rooms are paid by who sleeps in them. */
  groups: number[]
  shares: GroupShare[]
  /** What each traveller's share comes to when everything is split evenly. */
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

/** Every line carried by those it is for. Not rounded, so the shares of everyone add up to the total. */
function sharesOf(days: ReceiptDay[], groups: number[], dayCount: number): GroupShare[] {
  return [...new Set(groups)]
    .sort((a, b) => b - a)
    .map((size): GroupShare => {
      const share = (line: ReceiptLine) => line.amount * shareEach(groups, size, line.covers)
      const categories = new Map<string, number>()
      const byDay = days.map(({ lines }) =>
        lines.reduce((n, line) => {
          categories.set(line.category, (categories.get(line.category) ?? 0) + share(line))
          return n + share(line)
        }, 0),
      )
      const perPerson = byDay.reduce((n, amount) => n + amount, 0)
      return {
        size,
        count: groups.filter((other) => other === size).length,
        perPerson,
        perPersonPerDay: perPerson / dayCount,
        perGroup: perPerson * size,
        categories: [...categories].map(([category, amount]) => ({ category, perPerson: amount })),
        days: byDay,
      }
    })
}

export const shareWords = (size: number) =>
  size === 1 ? 'On your own' : size === 2 ? 'In a couple' : `In a group of ${size}`

export function tripReceipt(trip: TripOptions, now: ResolvedTrip = resolveTrip(trip)): Receipt {
  const round = (amount: number) => roundMoney(amount, trip.currency)
  const nights = new Map(
    tripDecisions(trip).flatMap((decision) =>
      decision.kind === 'stay' && decision.nights ? [[decision.id, decision.nights] as const] : [],
    ),
  )
  const sleeps = new Map(
    tripDecisions(trip).flatMap((decision) => {
      const option = decision.kind === 'stay' ? findOption(decision, now.chosen[decision.id]) : undefined
      return option ? [[decision.id, sleepsOf(trip, option)] as const] : []
    }),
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
      status: statusOf(item.amount, paid, estimate),
      ...(estimate ? { guess: true } : {}),
      ...(item.link ? { link: item.link } : {}),
      ...(item.decision ? { decision: item.decision } : {}),
      covers: item.covers ?? sleeps.get(item.decision ?? '') ?? 1,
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
    groups: now.groups,
    shares: sharesOf(list, now.groups, trip.dayCount),
    perPerson: round(all.total / now.party),
    perDay: round(all.total / trip.dayCount),
    perPersonPerDay: round(all.total / now.party / trip.dayCount),
    reserve: now.reserve,
    withReserve: all.total + now.reserve,
    checked: trip.checked,
    days: list,
  }
}

/** The receipt as a spreadsheet, in the currency shown: a row for each line with each person's part of it, then the totals. */
export function receiptCsv(trip: TripOptions): string {
  const receipt = tripReceipt(trip)
  const currency = shownCurrency(trip)
  const sizes = receipt.shares.map(({ size }) => size)
  const round = (amount: number) => shownAmount(trip, roundMoney(amount, trip.currency))
  const rows: unknown[][] = [
    [
      ...['Day', 'Date', 'Category', 'What', `Amount (${currency})`, `Paid (${currency})`, 'Status'],
      ...sizes.map((size) => `Each, ${shareWords(size).toLowerCase()} (${currency})`),
      'Link',
    ],
    ...receipt.days.flatMap((day) =>
      day.lines.map((line) => [
        day.index === null ? '' : day.index + 1,
        day.date,
        line.category,
        line.label + (line.night ? ` (night ${line.night.of} of ${line.night.nights})` : ''),
        round(line.amount),
        round(line.paid),
        STATUS_WORDS[line.status],
        ...sizes.map((size) => round(line.amount * shareEach(receipt.groups, size, line.covers))),
        line.link ?? '',
      ]),
    ),
    [
      ...[
        '',
        '',
        '',
        `Total for ${receipt.party}: ${sharingWords(receipt.groups)}`,
        round(receipt.total),
        round(receipt.paid),
        '',
      ],
      ...receipt.shares.map(({ perPerson }) => round(perPerson)),
      '',
    ],
    ['', '', '', 'Split evenly, each', round(receipt.perPerson), '', '', ...sizes.map(() => ''), ''],
  ]
  return rows.map((row) => row.map(csvValue).join(',')).join('\r\n') + '\r\n'
}

// --- Group sizes -----------------------------------------------------------------------------------

export interface PartyPrice {
  party: number
  groups: number[]
  total: number
  /** Split evenly, and by who shares a room. */
  perPerson: number
  shares: { size: number; perPerson: number }[]
  perDay: number
  remaining: number
  /** Unpaid and a guess. */
  estimated: number
  /** What to sleep in, stay by stay. */
  units: { decision: string; title: string; words: string }[]
}

/** One person fewer to two more, and for the number now also how they share and nobody sharing. */
function nearbySizes(trip: TripOptions): Sharing[] {
  const now = partyOf(trip)
  const from = Math.max(1, now - 1)
  const alone = Array<number>(now).fill(1)
  return [from, from + 1, from + 2, from + 3]
    .flatMap((people): Sharing[] => (people === now ? [people, groupsOf(trip), alone] : [people]))
    .filter((sharing, index, all) => all.findIndex((other) => sharingWords(other) === sharingWords(sharing)) === index)
}

/** The same plan for other numbers of people, or others sharing. */
export function comparePartySizes(trip: TripOptions, sizes: Sharing[] = nearbySizes(trip)): PartyPrice[] {
  return sizes.map((sharing): PartyPrice => {
    const party = peopleIn(sharing)
    const then = withSharing(trip, sharing)
    const plan = resolveTrip(then)
    return {
      party,
      groups: plan.groups,
      shares: tripReceipt(then, plan).shares.map(({ size, perPerson }) => ({ size, perPerson })),
      total: plan.total,
      perPerson: roundMoney(plan.total / party, trip.currency),
      perDay: roundMoney(plan.total / trip.dayCount, trip.currency),
      remaining: plan.remaining,
      estimated: plan.estimated,
      units: tripDecisions(then).flatMap((decision) => {
        const option = findOption(decision, plan.chosen[decision.id])
        const needed =
          option && decisionApplies(then, decision, plan.chosen, party) && unitsNeeded(then, decision, option)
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
