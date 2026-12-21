import { useMemo } from 'react'
import { ArrowRight, Scale } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { useLibrary } from '@/components/legal/CaseReview'
import { defaults } from '@/lib/legal/library'
import type { Plan } from '../block-planning/plan'
import { lawLines, type LawSection } from './law'

/** What the legal review holds for the working block, each line opening its part of Review. */
export default function Law({
  plan,
  blockId,
  scheduleId,
  open,
}: {
  plan: Plan
  blockId: string
  scheduleId: string
  open: (section: LawSection) => void
}) {
  const library = useLibrary(defaults)
  const lines = useMemo(() => lawLines(plan, library, blockId), [plan, library, blockId])
  const review = plan.schedules.find((s) => s.id === plan.reviewSchedule)
  return (
    <section aria-label="Law and stewardship plan" className="min-w-0">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Scale className="size-5 text-primary" aria-hidden="true" />
        Law and stewardship plan
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Reviewed for {review?.name}
        {scheduleId !== plan.reviewSchedule && ', not the schedule chosen above'}. These counts come from your answers
        and mapped records. They show what to settle, not that the block complies.
      </p>
      <ul className="mt-2 divide-y">
        {lines.map((line) => (
          <li key={line.id}>
            <button
              type="button"
              aria-label={'Review ' + line.label.toLowerCase()}
              onClick={() => open(line.id)}
              className="flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="min-w-0 flex-1 text-sm">
                <span className="font-semibold">{line.label}</span>
                <span className="ml-2 text-muted-foreground">{line.standing}</span>
                {line.detail && <span className="block text-xs text-muted-foreground">{line.detail}</span>}
              </span>
              {line.tone === 'raised' && <Badge tone="warning">Needs review</Badge>}
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
