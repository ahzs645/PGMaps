/** The figures at the top of the page, those that were chosen in the settings. Each opens what it is made of. */
import { StatGroup } from '@/components/ui/stat-group'
import { readAlso, shown } from '@/lib/tripOptions/currency'
import { duration } from '@/lib/tripOptions/format'
import type { TripOptions } from '@/lib/tripOptions/model'
import type { Receipt } from '@/lib/tripOptions/receipt'
import type { ResolvedTrip } from '@/lib/tripOptions/resolve'
import { FIGURES, type Figure } from './display'

export type FigurePart = 'receipt' | 'bookings' | 'days'
const OPENS: Record<Figure, { part: FigurePart; words: string }> = {
  total: { part: 'receipt', words: 'open the receipt' },
  remaining: { part: 'bookings', words: 'open what to book' },
  day: { part: 'days', words: 'open the days' },
  person: { part: 'receipt', words: 'open the receipt' },
  paid: { part: 'bookings', words: 'open what to book' },
  travel: { part: 'days', words: 'open the days' },
}

export function PlanFigures({
  trip,
  now,
  receipt,
  figures,
  part,
  onPart,
  phone,
}: {
  trip: TripOptions
  now: ResolvedTrip
  receipt: Receipt
  figures: Figure[]
  /** The part of the page that is open. */
  part: string
  onPart: (part: FigurePart) => void
  phone: boolean
}) {
  const travel = duration(now.travelMinutes)
  const values: Record<Figure, { value: string; note?: string }> = {
    total: { value: shown(trip, now.total), note: readAlso(trip, now.total) || undefined },
    remaining: { value: shown(trip, now.remaining) },
    day: {
      value: shown(trip, receipt.perDay),
      note: figures.includes('travel') ? undefined : `${travel} travel`,
    },
    person: { value: shown(trip, receipt.perPerson), note: readAlso(trip, receipt.perPerson) || undefined },
    paid: { value: shown(trip, now.paid) },
    travel: { value: travel },
  }
  const items = FIGURES.filter(({ id }) => figures.includes(id)).map((figure) => ({ ...figure, ...values[figure.id] }))
  if (!items.length) return null
  if (phone) {
    const [first, ...rest] = items
    return (
      <p className="flex flex-wrap items-baseline gap-x-2 text-xs" aria-label="The plan now">
        <span className="text-lg font-bold tabular-nums">{first.value}</span>
        <span className="text-muted-foreground">
          {[
            first.id === 'total' ? first.note : first.label.toLowerCase(),
            ...rest.map(({ label, value }) => `${value} ${label.toLowerCase()}`),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </p>
    )
  }
  return (
    <StatGroup
      variant="tiles"
      size="sm"
      aria-label="The plan now"
      items={items.map(({ id, label, value, note }) => ({
        label,
        value,
        note,
        onToggle: () => onPart(OPENS[id].part),
        pressed: part === OPENS[id].part,
        toggleLabel: `${label}: ${OPENS[id].words}`,
      }))}
    />
  )
}
