/**
 * How many are travelling, and what that does to a price. A ticket is one each, a double room one for two, a car one for
 * five, so each cost grows by how many of it the party needs. What was booked or checked for that many people wins over
 * the arithmetic. Pure and DOM-free.
 */
import type { Booking, CostItem, TripDecision, TripOption, TripOptions } from './model'

export const partyOf = (trip: TripOptions) => trip.work.party ?? trip.party
export const optionKey = (decision: string, option: string) => `${decision}/${option}`
export const purchaseKey = (id: string) => `buy/${id}`

/** How many of a thing that covers so many people a party needs. */
export const unitsFor = (people: number, covers: number) => Math.ceil(people / covers)

/** How many people the prices of an option are for, and how many one room of it sleeps. */
const pricedFor = (trip: TripOptions, option?: TripOption) => option?.pricedFor ?? trip.party
export const sleepsOf = (trip: TripOptions, option: TripOption) => option.sleeps ?? pricedFor(trip, option)

export interface UnitsNeeded {
  count: number
  unit: string
  sleeps: number
  /** Beds left over: three people in two double rooms leave one. */
  spare: number
}

/** The rooms or pods of a stay for a party. Null for anything that is not slept in. */
export function unitsNeeded(
  trip: TripOptions,
  decision: TripDecision,
  option: TripOption,
  people = partyOf(trip),
): UnitsNeeded | null {
  if (decision.kind !== 'stay') return null
  const sleeps = sleepsOf(trip, option)
  const count = unitsFor(people, sleeps)
  return { count, unit: option.unit ?? 'room', sleeps, spare: count * sleeps - people }
}

export const unitWords = ({ count, unit }: { count: number; unit: string }) =>
  `${count} ${unit}${count === 1 ? '' : 's'}`

/** "3 pods, one each" or "2 rooms for 2, 1 bed spare": a pod is never shared, so it has no spare bed to speak of. */
export function unitSentence(needed: UnitsNeeded): string {
  if (needed.sleeps === 1) return `${unitWords(needed)}, one each`
  const beds = needed.spare ? `, ${needed.spare} ${needed.spare === 1 ? 'bed' : 'beds'} spare` : ''
  return `${unitWords(needed)}, sleeping ${needed.sleeps}${needed.count > 1 ? ' each' : ''}${beds}`
}

/** What is booked of an option: recorded here, or marked in the file. */
export function bookingOf(
  trip: TripOptions,
  decision: string,
  option: TripOption,
): (Partial<Booking> & { party: number }) | null {
  const recorded = trip.work.bookings[optionKey(decision, option.id)]
  if (recorded) return recorded.cancelled ? null : recorded
  return option.booked ? { party: pricedFor(trip, option) } : null
}

const digits = new Map<string, number>()
/** To the smallest coin of the currency: whole yen, whole cents. */
export function roundMoney(amount: number, currency: string): number {
  let places = digits.get(currency)
  if (places === undefined) {
    places = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
    digits.set(currency, places)
  }
  const scale = 10 ** places
  return Math.round(amount * scale) / scale
}

const sum = (items: CostItem[], value: (item: CostItem) => number) => items.reduce((n, item) => n + value(item), 0)

/** Gives a group of costs a new total and paid amount, each keeping its share. The last takes what rounding leaves. */
function spread(items: CostItem[], total: number, paid: number, estimate: boolean, currency: string): CostItem[] {
  const before = sum(items, ({ amount }) => amount)
  let [left, unpaid] = [total, paid]
  return items.map(({ basis: _basis, paid: _paid, ...item }, index): CostItem => {
    const last = index === items.length - 1
    const share = before ? item.amount / before : index ? 0 : 1
    const amount = last ? left : roundMoney(total * share, currency)
    left = roundMoney(left - amount, currency)
    const paidHere = last ? unpaid : Math.min(unpaid, amount)
    unpaid = roundMoney(unpaid - paidHere, currency)
    return { ...item, amount, ...(paidHere ? { paid: paidHere } : {}), ...(estimate ? { basis: 'estimate' } : {}) }
  })
}

/**
 * The costs of one thing (an option taken, a purchase, or a cost on its own) for a party. Amounts come from the booking,
 * then a price checked for that many people, then the file's price times how many more of it they need. A stay priced
 * that last way is an estimate: nobody has seen that room for that many.
 */
export function costsForParty(
  trip: TripOptions,
  items: CostItem[],
  people: number,
  of: { key?: string; option?: TripOption; stay?: boolean } = {},
): CostItem[] {
  const base = pricedFor(trip, of.option)
  const covers = (item?: CostItem) => item?.covers ?? (of.option && of.stay ? sleepsOf(trip, of.option) : 1)
  const booking = of.key ? trip.work.bookings[of.key] : undefined
  const checked = of.key ? trip.work.prices[of.key]?.[people] : undefined
  const round = (amount: number) => roundMoney(amount, trip.currency)

  if (booking && !booking.cancelled) {
    const same = people === booking.party
    const each = of.option && of.stay ? sleepsOf(trip, of.option) : covers(items[0])
    const scaled = round((booking.price * unitsFor(people, each)) / unitsFor(booking.party, each))
    const total = Math.max(same ? booking.price : (checked?.amount ?? scaled), booking.paid)
    return spread(items, total, booking.paid, !same && !checked, trip.currency)
  }
  const paidOf = (item: CostItem) => (booking?.cancelled ? 0 : (item.paid ?? 0))
  if (checked) {
    const paid = sum(items, paidOf)
    return spread(items, Math.max(checked.amount, paid), paid, false, trip.currency)
  }
  if (people === base && !booking) return items
  return items.map(({ paid: _paid, ...item }): CostItem => {
    const paid = paidOf({ ...item, paid: _paid })
    const factor = unitsFor(people, covers(item)) / unitsFor(base, covers(item))
    return {
      ...item,
      amount: Math.max(round(item.amount * factor), paid),
      ...(paid ? { paid } : {}),
      ...(of.stay && people !== base ? { basis: 'estimate' } : {}),
    }
  })
}
