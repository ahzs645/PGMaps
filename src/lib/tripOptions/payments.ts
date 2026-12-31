/**
 * Who paid for what is booked, and what would make it even: each group that shares rooms carries its own rooms and its
 * people's part of everything else. Pure and DOM-free.
 */
import { shown } from './currency'
import { edited, type Author } from './edits'
import type { PaidBy, TripOptions } from './model'
import { groupsOf, shareEach } from './party'
import { roundMoney } from './round'
import { tripBookings, type BookingLine } from './receipt'

/** What each group is called when it comes to paying. The first is whoever keeps the trip. */
export const payersOf = (trip: TripOptions): string[] => {
  const groups = groupsOf(trip)
  return groups.map((size, index) => {
    const usual =
      index === 0
        ? 'You'
        : groups.length === 2
          ? `Other ${size === 1 ? 'person' : size === 2 ? 'couple' : 'group'}`
          : `Group ${index + 1}`
    return trip.work.payers?.[index] || usual
  })
}

/** What each group should carry of an amount paid for a booking. */
const ownParts = (groups: number[], { covers }: Pick<BookingLine, 'covers'>, amount: number) =>
  groups.map((size) => amount * size * shareEach(groups, size, covers))

/** What each group paid of a booking, or undefined where nobody said. */
export function paidParts(trip: TripOptions, line: BookingLine): number[] | undefined {
  const by = trip.work.paidBy?.[line.key]
  const groups = groupsOf(trip)
  if (by === undefined || !line.paid) return undefined
  if (by === 'own') return ownParts(groups, line, line.paid)
  if (typeof by === 'number') return by < groups.length ? groups.map((_, i) => (i === by ? line.paid : 0)) : undefined
  return groups.map((_, index) => by[index] ?? 0)
}

/** "You", "Each their own", or "You ¥3,000, Other couple ¥1,000". */
export function paidByWords(trip: TripOptions, line: BookingLine): string | undefined {
  const parts = paidParts(trip, line)
  if (!parts) return undefined
  const by = trip.work.paidBy?.[line.key]
  const names = payersOf(trip)
  if (by === 'own') return 'Each their own'
  if (typeof by === 'number') return names[by]
  return parts.flatMap((amount, i) => (amount ? `${names[i]} ${shown(trip, amount)}` : [])).join(', ')
}

export interface Payments {
  payers: { name: string; paid: number; /** Their part of what is paid so far. */ share: number }[]
  /** Paid, and nobody said by whom. */
  unsaid: { amount: number; keys: string[] }
  /** The fewest payments that make it even. */
  owed: { from: string; to: string; amount: number }[]
}

export function tripPayments(trip: TripOptions, lines: BookingLine[] = tripBookings(trip)): Payments {
  const groups = groupsOf(trip)
  const payers = payersOf(trip).map((name) => ({ name, paid: 0, share: 0 }))
  const unsaid = { amount: 0, keys: [] as string[] }
  for (const line of lines) {
    if (!line.paid) continue
    const parts = paidParts(trip, line)
    const said = parts?.reduce((n, part) => n + part, 0) ?? 0
    const left = roundMoney(line.paid - said, trip.currency)
    if (left > 0) unsaid.amount += left
    if (!parts) unsaid.keys.push(line.key)
    for (const [index, part] of ownParts(groups, line, said).entries()) {
      payers[index].share += part
      payers[index].paid += parts?.[index] ?? 0
    }
  }
  const owed: Payments['owed'] = []
  const open = payers.map(({ name, paid, share }) => ({ name, over: paid - share }))
  for (let step = 0; step < payers.length; step++) {
    open.sort((a, b) => a.over - b.over)
    const [from, to] = [open[0], open[open.length - 1]]
    const amount = roundMoney(Math.min(-from.over, to.over), trip.currency)
    if (!(amount > 0)) break
    owed.push({ from: from.name, to: to.name, amount })
    from.over += amount
    to.over -= amount
  }
  return { payers, unsaid, owed }
}

/** Says who paid for bookings, or with null that it is not known. */
export function setPaidBy(trip: TripOptions, keys: string[], by: PaidBy | null, author: Author) {
  const lines = tripBookings(trip)
  const names = payersOf(trip)
  const found = keys.map((key) => {
    const line = lines.find((item) => item.key === key)
    if (!line) throw Error('Choose a booking from the current plan.')
    if (Array.isArray(by) && by.reduce((n, part) => n + part, 0) > line.paid + 0.5)
      throw Error(`Only ${shown(trip, line.paid)} is paid for ${line.title}.`)
    return line
  })
  if (typeof by === 'number' && !names[by]) throw Error('Nobody of that name pays for this trip.')
  const paidBy = Object.fromEntries(Object.entries(trip.work.paidBy ?? {}).filter(([key]) => !keys.includes(key)))
  if (by !== null) for (const key of keys) paidBy[key] = by
  const who = by === null ? 'not said' : by === 'own' ? 'each their own' : Array.isArray(by) ? 'shared' : names[by]
  return edited(
    trip,
    { paidBy: Object.keys(paidBy).length ? paidBy : undefined },
    author,
    `Paid by ${who}: ${found.length === 1 ? found[0].title : `${found.length} bookings`}`,
  )
}

export function namePayers(trip: TripOptions, names: string[], author: Author) {
  const payers = names.map((name) => name.trim().slice(0, 60))
  if (payers.join('|') === payersOf(trip).join('|')) return trip
  return edited(
    trip,
    { payers: payers.some(Boolean) ? payers : undefined },
    author,
    `Paying: ${payers.filter(Boolean).join(', ')}`,
  )
}
