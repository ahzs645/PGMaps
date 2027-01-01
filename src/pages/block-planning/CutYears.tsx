import { useState } from 'react'
import { SelectField } from '@/components/ui/form-field'
import { TextButton } from '@/components/ui/text-button'
import { ToolDisclosure } from '@/components/ui/tool-section'
import type { Period } from '../forest-patches/analysis'
import { setEntry } from './edits'
import { periodYears, requestedEntry, type Plan, type ScheduleEntry } from './plan'
import type { PlanAnalysis } from './planAnalysis'
import { changeWords, periodIn } from './targetReading'

/** Each year a plan is usually set for, then the periods the calculation reports. */
const yearChoices = (start: number, own: number | null) =>
  [...new Set([...Array.from({ length: 21 }, (_, i) => start + i), ...periodYears(start), ...(own ? [own] : [])])].sort(
    (a, b) => a - b,
  )

const cutWords = (year: number | null) => (year === null ? 'not cut' : `cut in ${year}`)

type Change = { schedule: string; block: string; to: number | null; words: string; before: Period[] }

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
  const [change, setChange] = useState<Change | null>(null)
  // Each block's own entry in this schedule before the first try, to put back.
  const [first, setFirst] = useState<{ schedule: string; entries: Record<string, ScheduleEntry | undefined> } | null>(
    null,
  )
  const name = plan.schedules.find((s) => s.id === schedule)?.name ?? schedule
  // The sentence is about the last try: a year set elsewhere since then makes it untrue.
  const stands = change?.schedule === schedule && requestedEntry(plan, schedule, change.block).year === change.to
  const before = stands ? change.before.find((p) => p.year === year) : undefined
  const tried =
    first?.schedule === schedule
      ? Object.entries(first.entries).filter(
          ([id, entry]) =>
            plan.blocks.some((b) => b.id === id) &&
            plan.schedules.find((s) => s.id === schedule)?.entries[id]?.year !== entry?.year,
        )
      : []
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
            return (
              <SelectField
                key={block.id}
                label={block.name}
                value={String(entry.year ?? '')}
                onValueChange={(value) => {
                  const to = value ? Number(value) : null
                  const own = plan.schedules.find((s) => s.id === schedule)?.entries[block.id]
                  setFirst((f) => {
                    const entries = f?.schedule === schedule ? f.entries : {}
                    return block.id in entries ? f : { schedule, entries: { ...entries, [block.id]: own } }
                  })
                  setChange({
                    schedule,
                    block: block.id,
                    to,
                    words: `With ${block.name} ${cutWords(to)} (was ${entry.year ?? 'not cut'})`,
                    before: result.runs.find((r) => r.schedule === schedule)!.periods,
                  })
                  edit((p) => setEntry(p, schedule, block.id, { ...entry, year: to }))
                }}
              >
                <option value="">Not cut</option>
                {yearChoices(plan.area.startYear, entry.year).map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </SelectField>
            )
          })}
        </div>
        {tried.length > 0 && (
          <TextButton
            onClick={() => {
              edit((p) => tried.reduce((next, [id, entry]) => setEntry(next, schedule, id, entry), p))
              setChange(null)
              setFirst(null)
            }}
          >
            Put the years back
          </TextButton>
        )}
      </div>
    </ToolDisclosure>
  )
}
