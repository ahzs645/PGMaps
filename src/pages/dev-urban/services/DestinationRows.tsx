import type { ReactNode } from 'react'
import { LegendItem } from '@/components/ui/map-panels'
import { formatNumber } from '@/lib/format'
import { COLORS } from './inventory'
import { CATEGORIES, LABELS, type DestinationKind, type destinationCounts } from './model'

interface Props {
  counts: ReturnType<typeof destinationCounts>
  detail: (kind: DestinationKind) => ReactNode
}

export function DestinationRows({ counts, detail }: Props) {
  return (
    <div className="space-y-2" aria-live="polite">
      {CATEGORIES.map((key) => {
        const note = detail(key)
        return (
          <div key={key}>
            <LegendItem
              color={COLORS[key]}
              label={LABELS[key]}
              value={formatNumber(counts[key], { fallback: 'Unavailable' })}
            />
            {note && <p className="pl-5 text-muted-foreground">{note}</p>}
          </div>
        )
      })}
      {counts.education !== null && counts.education > 0 && (
        <p>
          {counts.child_care} child care · {counts.school_k12} K–12 · {counts.post_secondary} post-secondary
        </p>
      )}
    </div>
  )
}
