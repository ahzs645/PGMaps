/**
 * Who is travelling, and what that does to a price. A ticket is one each, a double room one for two, a car one for
 * five, so each cost grows by how many of it the party needs. Who shares a room is a list of group sizes: [2, 2] is two
 * couples, [2, 1] a couple and a single. What was booked or checked for that many people wins over the arithmetic.
 * Pure and DOM-free.
 */
import { inTrip } from './currency'
import { roundMoney } from './round'
import { MAX_PARTY, type Booking, type CostItem, type TripDecision, type TripOption, type TripOptions } from './model'

export const partyOf = (trip: TripOptions) => trip.work.party ?? trip.party
export const optionKey = (decision: string, option: string) => `${decision}/${option}`
export const purchaseKey = (id: string) => `buy/${id}`

// --- Who shares ----------------------------------------------------------------------------------

/** People, or the groups they share rooms in. A number alone pairs up, and an odd one sleeps on their own. */
export type Sharing = number | readonly number[]

export const couplesOf = (people: number): number[] => [
  ...Array<number>(Math.floor(people / 2)).fill(2),
  ...(people % 2 ? [1] : []),
]
const groupsIn = (sharing: Sharing) => (typeof sharing === 'number' ? couplesOf(sharing) : sharing)
export const peopleIn = (sharing: Sharing) =>
  typeof sharing === 'number' ? sharing : sharing.reduce((n, size) => n + size, 0)
export const groupsOf = (trip: TripOptions): number[] => trip.work.groups ?? couplesOf(partyOf(trip))

/** The same trip with other people sharing in other ways. */
export function withSharing(trip: TripOptions, sharing: Sharing): TripOptions {
  const groups = [...groupsIn(sharing)].sort((a, b) => b - a)
  const party = peopleIn(groups)
  const usual = groups.join() === couplesOf(party).join()
  return {
    ...trip,
    work: { ...trip.work, party: party === trip.party ? undefined : party, groups: usual ? undefined : groups },
  }
}

/** "4", "2+2" or "2+1+1" as somebody types it. */
export function readSharing(text: string): Sharing {
  const sizes = text.split('+').map((part) => Number(part.trim() || NaN))
  if (!sizes.every((size) => Number.isInteger(size) && size > 0) || peopleIn(sizes) > MAX_PARTY)
    throw Error(`Give a number of people such as 4, or who shares such as 2+1, up to ${MAX_PARTY} in all.`)
  return sizes.length === 1 ? sizes[0] : sizes
}

const GROUP_NAMES: Record<number, [one: string, many: string]> = { 1: ['single', 'singles'], 2: ['couple', 'couples'] }
/** "2 couples", "1 couple and 1 single", "1 group of 3". */
export function sharingWords(sharing: Sharing): string {
  const count = new Map<number, number>()
  for (const size of groupsIn(sharing)) count.set(size, (count.get(size) ?? 0) + 1)
  const parts = [...count]
    .sort(([a], [b]) => b - a)
    .map(([size, many]) => {
      const [one, more] = GROUP_NAMES[size] ?? [`group of ${size}`, `groups of ${size}`]
      return `${many} ${many === 1 ? one : more}`
    })
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

/**
 * How many of a thing that covers so many people are needed. Something for two is shared inside a group only, so two
 * singles take two double rooms. What covers more, a cabin or a car, is picked to share and is filled.
 */
export const unitsFor = (sharing: Sharing, covers: number): number =>
  covers === 2
    ? groupsIn(sharing).reduce((n, size) => n + Math.ceil(size / 2), 0)
    : Math.ceil(peopleIn(sharing) / covers)

/** Every way so many people can share, biggest groups first. Past six it is couples or singles, and no longer a list. */
export function waysToShare(people: number): number[][] {
  const alone = Array<number>(people).fill(1)
  if (people > 6) return [couplesOf(people), alone]
  const parts = (left: number, most: number): number[][] =>
    left
      ? Array.from({ length: Math.min(left, most) }, (_, i) => Math.min(left, most) - i).flatMap((size) =>
          parts(left - size, size).map((rest) => [size, ...rest]),
        )
      : [[]]
  return parts(people, 4)
}

/** The part of such a cost that one person in a group of this size carries. */
export const shareEach = (groups: readonly number[], size: number, covers: number): number =>
  covers === 2 ? Math.ceil(size / 2) / size / unitsFor(groups, 2) : 1 / peopleIn(groups)

/** What a checked price is kept under: the people, and their rooms when that is not what so many usually take. */
export function priceKey(sharing: Sharing, covers: number): string {
  const [people, units] = [peopleIn(sharing), unitsFor(sharing, covers)]
  return units === unitsFor(people, covers) ? String(people) : `${people}x${units}`
}

// --- Rooms and pods ------------------------------------------------------------------------------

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
  sharing: Sharing = groupsOf(trip),
): UnitsNeeded | null {
  if (decision.kind !== 'stay') return null
  const sleeps = sleepsOf(trip, option)
  const count = unitsFor(sharing, sleeps)
  return { count, unit: option.unit ?? 'room', sleeps, spare: count * sleeps - peopleIn(sharing) }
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
  given: CostItem[],
  sharing: Sharing,
  of: { key?: string; option?: TripOption; stay?: boolean } = {},
): CostItem[] {
  const people = peopleIn(sharing)
  const base = pricedFor(trip, of.option)
  const sleeps = of.option && of.stay ? sleepsOf(trip, of.option) : undefined
  const covers = (item?: CostItem) => item?.covers ?? sleeps ?? 1
  const booking = of.key ? trip.work.bookings[of.key] : undefined
  const checked = of.key ? trip.work.prices[of.key]?.[priceKey(sharing, sleeps ?? 1)] : undefined
  const round = (amount: number) => roundMoney(amount, trip.currency)
  // From here on everything is in the trip's currency.
  const items = given.map(({ currency, rate, ...item }): CostItem => {
    if (!currency) return item
    const here = (amount: number) => round(inTrip(trip, amount, { currency, rate }))
    return { ...item, amount: here(item.amount), ...(item.paid ? { paid: here(item.paid) } : {}) }
  })
  const seen = checked && round(inTrip(trip, checked.amount, checked))

  if (booking && !booking.cancelled) {
    const each = sleeps ?? covers(items[0])
    const [need, have] = [unitsFor(sharing, each), booking.units ?? unitsFor(booking.party, each)]
    const same = people === booking.party && need === have
    const [price, paid] = [booking.price, booking.paid].map((amount) => round(inTrip(trip, amount, booking)))
    const total = Math.max(same ? price : (seen ?? round((price * need) / have)), paid)
    return spread(items, total, paid, !same && !checked, trip.currency)
  }
  const paidOf = (item: CostItem) => (booking?.cancelled ? 0 : (item.paid ?? 0))
  if (seen !== undefined) {
    const paid = sum(items, paidOf)
    return spread(items, Math.max(seen, paid), paid, false, trip.currency)
  }
  // Rules are worked out for these very people already.
  const ruled = !!of.option?.rules
  const usual = ruled || (people === base && unitsFor(sharing, sleeps ?? 2) === unitsFor(base, sleeps ?? 2))
  if (usual && !booking) return items
  return items.map(({ paid: _paid, ...item }): CostItem => {
    const paid = paidOf({ ...item, paid: _paid })
    const factor = ruled ? 1 : unitsFor(sharing, covers(item)) / unitsFor(base, covers(item))
    return {
      ...item,
      amount: Math.max(round(item.amount * factor), paid),
      ...(paid ? { paid } : {}),
      ...(of.stay && !usual ? { basis: 'estimate' } : {}),
    }
  })
}
