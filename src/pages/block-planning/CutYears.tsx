import { useState } from 'react'
import { SelectField } from '@/components/ui/form-field'
import { ToolDisclosure } from '@/components/ui/tool-section'
import type { Period } from '../forest-patches/analysis'
import { setEntry } from './edits'
import { periodYears, requestedEntry, type Plan } from './plan'
import type { PlanAnalysis } from './planAnalysis'
import { changeWords, periodIn } from './targetReading'

const cutWords = (year: number | null) => (year === null ? 'not cut' : `cut in ${year}`)

/**
 * The year each block is cut in the schedule on the map, beside the graph it moves. One sentence says what
 * the last change did to the patches in the year on the map.
 */
export function CutYears({
  plan,
  schedule,
  result,
  settled,
  year,
  edit,
}: {
  plan: Plan
  schedule: string
  result: PlanAnalysis
  /** Whether `result` is for the plan as it stands, not the one before the last change. */
  settled: boolean
  year: number
  edit: (change: (plan: Plan) => Plan) => void
}) {
  const [change, setChange] = useState<{ schedule: string; words: string; before: Period[] } | null>(null)
  const name = plan.schedules.find((s) => s.id === schedule)?.name ?? schedule
  const before = change?.schedule === schedule ? change.before.find((p) => p.year === year) : undefined
  return (
    <ToolDisclosure label="Try other cut years">
      <div className="space-y-2" data-testid="block-planning-cut-years">
        {before ? (
          <p className="text-xs" role="status">
            {settled ? `${change!.words}, ${changeWords(before, periodIn(result, schedule, year))}` : 'Calculating…'}
          </p>
        ) : (
          <p className="text-2xs text-muted-foreground">Changes {name} in this plan.</p>
        )}
        <div className="grid grid-cols-2 gap-2 [@container(min-width:28rem)]:grid-cols-3">
          {plan.blocks.map((block) => {
            const entry = requestedEntry(plan, schedule, block.id)
            const years = [...new Set([...periodYears(plan.area.startYear), ...(entry.year ? [entry.year] : [])])]
            return (
              <SelectField
                key={block.id}
                label={block.name}
                value={String(entry.year ?? '')}
                onValueChange={(value) => {
                  const to = value ? Number(value) : null
                  setChange({
                    schedule,
                    words: `With ${block.name} ${cutWords(to)} (was ${entry.year ?? 'not cut'})`,
                    before: result.runs.find((r) => r.schedule === schedule)!.periods,
                  })
                  edit((p) => setEntry(p, schedule, block.id, { ...entry, year: to }))
                }}
              >
                <option value="">Not cut</option>
                {years
                  .sort((a, b) => a - b)
                  .map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
              </SelectField>
            )
          })}
        </div>
      </div>
    </ToolDisclosure>
  )
}
