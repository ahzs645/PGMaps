import { useMemo } from 'react'
import { ArrowRight, ClipboardCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { useLibrary } from '@/components/legal/CaseReview'
import { defaults } from '@/lib/legal/library'
import { localDayOf } from '@/lib/state/clock'
import { recordIdsOf } from '../block-planning/acquire/record'
import type { Plan } from '../block-planning/plan'
import { fillFromMaps, lawLines, mapAnswersLeft, type LawSection, type WorkedOut } from './law'

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** Where the full review of the working block stands, each line opening its part of Review. */
export default function Law({
  plan,
  blockId,
  scheduleId,
  known,
  busy,
  open,
  change,
}: {
  plan: Plan
  blockId: string
  scheduleId: string
  /** Worked out above for the chosen schedule. It speaks for the review only when that is the one reviewed. */
  known: WorkedOut
  busy: boolean
  open: (section: LawSection) => void
  change: (edit: (plan: Plan) => Plan) => void
}) {
  const library = useLibrary(defaults)
  const same = scheduleId === plan.reviewSchedule
  const { ground, fsp } = known
  const worked = useMemo(() => (same ? { ground, fsp } : {}), [same, ground, fsp])
  const lines = useMemo(() => lawLines(plan, library, blockId, worked), [plan, library, blockId, worked])
  const left = useMemo(() => mapAnswersLeft(plan, library, blockId, worked), [plan, library, blockId, worked])
  const review = plan.schedules.find((s) => s.id === plan.reviewSchedule)
  const plans = worked.fsp && !worked.fsp.guessed && !recordIdsOf(plan, blockId).fsp ? 'FSP ' + worked.fsp.id : ''
  return (
    <section aria-label="Full review" className="mt-5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center text-lg font-semibold">
          Full review
          <InfoTip label="About the full review">
            Every question the law asks about this block, for {review?.name}
            {!same && ', not the schedule chosen above'}. What you answer there replaces what is worked out above.
          </InfoTip>
        </h2>
        {(left > 0 || plans) && (
          <span className="flex items-center">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                change((current) => fillFromMaps(current, library, blockId, worked, localDayOf(Date.now())))
              }
            >
              <ClipboardCheck aria-hidden="true" />
              Fill in from the maps
            </Button>
            <InfoTip label="What filling in from the maps does">
              {[
                left > 0 && `Answers ${count(left, 'question')}`,
                plans && `${left > 0 ? 'records' : 'Records'} ${plans}`,
              ]
                .filter(Boolean)
                .join(' and ')}{' '}
              from the records read for this block, each with its source and the day it was read. Your own answers stay.
              Change any of them in Review.
            </InfoTip>
          </span>
        )}
      </div>
      <ul className="mt-1 grid gap-x-8 border-t md:grid-cols-2">
        {lines.map((line) => (
          <li key={line.id} className="border-b">
            <button
              type="button"
              aria-label={'Review ' + line.label.toLowerCase()}
              onClick={() => open(line.id)}
              className="flex h-full w-full items-center gap-2 rounded-sm py-2 text-left text-sm hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{line.label}</span>
                <span className="block text-muted-foreground">{line.standing}</span>
                {line.tone === 'raised' && line.detail && (
                  <span className="block text-xs text-muted-foreground">{line.detail}</span>
                )}
              </span>
              {line.tone === 'raised' && <Badge tone="warning">Needs review</Badge>}
              <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
