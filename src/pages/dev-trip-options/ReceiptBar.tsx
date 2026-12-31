/** How sure the total is: what is paid, what is left at a price somebody saw, and what is a guess. */
import { StackedShareBar } from '@/components/ui/share-bars'
import { shown } from '@/lib/tripOptions/currency'
import type { TripOptions } from '@/lib/tripOptions/model'
import type { Receipt } from '@/lib/tripOptions/receipt'

export function ReceiptBar({ trip, receipt }: { trip: TripOptions; receipt: Receipt }) {
  const parts = [
    { key: 'paid', label: 'Paid', value: receipt.paid, color: 'hsl(var(--success))' },
    { key: 'seen', label: 'To pay', value: receipt.seen, color: 'hsl(var(--primary))' },
    { key: 'guess', label: 'Estimated', value: receipt.estimated, color: 'hsl(var(--muted-foreground) / 0.4)' },
  ].filter(({ value }) => value > 0)
  if (!parts.length) return null
  return (
    <div className="space-y-1.5" data-testid="receipt-bar">
      <StackedShareBar
        aria-hidden
        className="h-2"
        total={receipt.total}
        segments={parts.map(({ label, value, ...part }) => ({
          ...part,
          value,
          title: `${label} ${shown(trip, value)}`,
        }))}
      />
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {parts.map(({ key, label, value, color }) => (
          <li key={key} className="flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ backgroundColor: color }} aria-hidden />
            <span className="text-muted-foreground">{label}</span>
            <span className="tabular-nums">{shown(trip, value)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
