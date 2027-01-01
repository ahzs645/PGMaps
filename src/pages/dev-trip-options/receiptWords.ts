/** What the receipt and the bill say about a cost. */
import { shortDate } from '@/lib/tripOptions/format'
import type { CategoryLine, LineStatus, Receipt } from '@/lib/tripOptions/receipt'
import { plural } from './shared'

export const TONE: Record<LineStatus, 'success' | 'info' | 'warning' | undefined> = {
  paid: 'success',
  part: 'info',
  seen: undefined,
  estimate: 'warning',
}

export const dayWords = ({ index, date }: { index: number | null; date: string }) =>
  index === null ? 'Any day' : `Day ${index + 1}${date ? ` · ${shortDate(date)}` : ''}`

/** "3 nights from Thu, Jan 28", "11 days", "Day 4" on a trip without dates. */
export function whenWords({ days }: Pick<Receipt, 'days'>, { days: on, nights }: CategoryLine): string {
  if (!on.length) return 'Any day'
  const { date } = days[on[0]]
  const first = date ? shortDate(date) : `Day ${on[0] + 1}`
  if (nights) return `${plural(nights, 'night')} from ${first}`
  return on.length > 1 ? plural(on.length, 'day') : first
}
