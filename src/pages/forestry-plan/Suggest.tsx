import { useState } from 'react'
import { ArrowRight, CalendarRange } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FormField, FORM_ROW_INPUT_CLASS, SelectField } from '@/components/ui/form-field'
import { useMyDefaults } from '@/lib/forestry/myDefaults/web'
import { addSchedule, setEntry } from '../block-planning/edits'
import type { Plan } from '../block-planning/plan'
import type { ProjectParts } from '../block-planning/store'
import { Opens } from './Opens'
import type { BlockFacts } from './auto/facts'
import { planGaps } from './auto/gaps'
import { movable, suggestedEntries, suggestYears, type Outcome, type Suggestion } from './auto/suggest'

function Problems({ title, outcome }: { title: string; outcome: Outcome }) {
  return (
    <div className="min-w-0">
      <h4 className="font-semibold">
        {title}: {outcome.problems.length ? outcome.problems.length + ' over a limit' : 'nothing over a limit'}
      </h4>
      {outcome.problems.length > 0 && (
        <ul className="mt-1 list-inside list-disc text-muted-foreground">
          {outcome.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Longer spreads to try, in years, up to the longest that can be asked for. */
const LONGER = [15, 20, 25, 30, 40]

/** A name no schedule has yet, so a second suggestion can be told from the first. */
function suggestedName(plan: Plan, group: string) {
  const base = (group ? `Suggested · ${group}` : 'Suggested').slice(0, 74)
  let name = base
  for (let i = 2; plan.schedules.some((s) => s.name === name); i++) name = `${base} ${i}`
  return name
}

/** Suggest a cut year for each block in a group, and add it to the plan as a schedule of its own. */
export function Suggest({
  plan,
  scheduleId,
  group,
  facts,
  busy,
  change,
}: {
  plan: Plan
  scheduleId: string
  /** The blocks shown: the whole plan, a timber supply area, a BCTS operating area or a timber sale. */
  group: { label: string; blockIds: string[]; from?: number }
  facts: BlockFacts[]
  busy: boolean
  change: (edit: (parts: ProjectParts) => ProjectParts, added?: string) => Promise<void>
}) {
  const mine = useMyDefaults()
  const [start, setStart] = useState(
    // This year's cuts are already settled, so the first one that can move is next year's.
    String(Math.max(plan.area.startYear, group.from ?? 0, new Date().getFullYear() + 1)),
  )
  const [years, setYears] = useState(String(mine.spread))
  const [even, setEven] = useState<'volume' | 'area'>(mine.even)
  const [ceiling, setCeiling] = useState(String(mine.ceiling ?? ''))
  const [made, setMade] = useState<{
    suggestion: Suggestion
    start: number
    even: 'volume' | 'area'
    longer?: { years: number; problems: number }
  } | null>(null)
  const [failure, setFailure] = useState('')
  const count = group.blockIds.filter((id) => movable(plan, scheduleId, id)).length
  const schedule = plan.schedules.find((s) => s.id === scheduleId)!
  function suggest(over = Number(years)) {
    setFailure('')
    setMade(null)
    try {
      const gap = planGaps(plan, scheduleId, mine.assume.beside)
      const limit = ceiling.trim() === '' ? undefined : Number(ceiling)
      if (limit !== undefined && !(limit > 0 && limit <= 100)) throw Error('Enter a watershed ceiling from 1 to 100%.')
      const spread = (years: number) =>
        suggestYears({
          plan,
          scheduleId,
          blockIds: group.blockIds,
          start: Number(start),
          years,
          even,
          ceiling: limit,
          facts,
          assume: mine.assume,
          gap,
        })
      const suggestion = spread(over)
      const left = suggestion.after.problems.length
      // Where a limit is still broken, the first longer spread that breaks fewer is offered, not taken.
      const longer = left
        ? LONGER.filter((y) => y > over)
            .map((years) => ({ years, problems: spread(years).after.problems.length }))
            .find((l) => l.problems < left)
        : undefined
      setYears(String(over))
      setMade({ start: Number(start), even, suggestion, ...(longer ? { longer } : {}) })
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Could not suggest years.')
    }
  }
  const keep = ({ suggestion }: NonNullable<typeof made>) => {
    const name = suggestedName(plan, group.blockIds.length === plan.blocks.length ? '' : group.label)
    return change((parts) => {
      const added = addSchedule(parts.plan, { kind: 'copy', name, from: scheduleId })
      const next = suggestedEntries(parts.plan, scheduleId, suggestion).reduce(
        (p, { id, entry }) => setEntry(p, added.id, id, entry),
        added.plan,
      )
      return { ...parts, plan: next }
    }, name)
  }
  const unit = made?.even === 'volume' ? 'm³' : 'ha'
  const round = (n: number) => n.toLocaleString('en-CA', { maximumFractionDigits: made?.even === 'volume' ? 0 : 1 })
  return (
    <Opens
      label="Suggest cut years"
      title={`Suggest cut years · ${group.label}`}
      className="mt-4"
      icon={<CalendarRange className="size-4" aria-hidden="true" />}
    >
      <p className="text-muted-foreground">
        Moves the years of {count} {count === 1 ? 'block' : 'blocks'} in {schedule.name} so fewer limits are broken,
        then evens out what is cut each year. It checks opening sizes beside each other, clearing in each watershed and
        the dates fertilized stands are left until. It does not weigh road cost, haul, views or mill demand.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FormField label="First year">
          <input
            className={FORM_ROW_INPUT_CLASS}
            type="number"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </FormField>
        <FormField label="Years to spread over">
          <input
            className={FORM_ROW_INPUT_CLASS}
            type="number"
            min="1"
            max="40"
            value={years}
            onChange={(e) => setYears(e.target.value)}
          />
        </FormField>
        <SelectField
          className={FORM_ROW_INPUT_CLASS}
          label="Even out"
          value={even}
          onValueChange={(v) => setEven(v as 'volume' | 'area')}
        >
          <option value="area">Hectares</option>
          <option value="volume">Timber volume</option>
        </SelectField>
        <FormField label="Watershed ceiling (%)" hint="Used where no order sets one. Optional.">
          <input
            className={FORM_ROW_INPUT_CLASS}
            type="number"
            min="1"
            max="100"
            value={ceiling}
            onChange={(e) => setCeiling(e.target.value)}
          />
        </FormField>
      </div>
      <Button size="sm" className="mt-3" disabled={!count} onClick={() => suggest()}>
        Suggest years
      </Button>
      {failure && (
        <p role="alert" className="mt-2 text-destructive">
          {failure}
        </p>
      )}
      {made && (
        <section aria-label="Suggested years" className="mt-4 space-y-3 border-t pt-3">
          <div className="grid gap-3 md:grid-cols-2">
            <Problems title={'Now'} outcome={made.suggestion.before} />
            <Problems title={'Suggested'} outcome={made.suggestion.after} />
          </div>
          {made.longer && (
            <div className="flex flex-wrap items-center gap-2">
              <p>
                Over {made.longer.years} years,{' '}
                {made.longer.problems
                  ? `only ${made.longer.problems} would be over a limit`
                  : 'nothing would be over a limit'}
                .
              </p>
              <Button size="sm" variant="outline" onClick={() => suggest(made.longer!.years)}>
                Spread over {made.longer.years} years
              </Button>
            </div>
          )}
          <div className="grid items-start gap-4 md:grid-cols-2">
            <table className="w-full">
              <caption className="pb-1 text-left font-semibold">Cut year</caption>
              <tbody className="divide-y">
                {made.suggestion.years.map((y) => (
                  <tr key={y.id}>
                    <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                      {y.name}
                    </th>
                    <td className="whitespace-nowrap px-2 text-right tabular-nums">
                      {y.now === y.next ? (
                        <span className="text-muted-foreground">{y.now}, no change</span>
                      ) : (
                        <>
                          {y.now} <ArrowRight className="inline size-3" aria-label="to" /> <strong>{y.next}</strong>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <table className="w-full">
              <caption className="pb-1 text-left font-semibold">Cut each year ({unit})</caption>
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="text-left font-medium">Year</th>
                  <th className="px-2 text-right font-medium">Now</th>
                  <th className="px-2 text-right font-medium">Suggested</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {made.suggestion.after.totals.map((next, i) => (
                  <tr key={i}>
                    <th scope="row" className="py-1.5 text-left font-medium">
                      {made.start + i}
                    </th>
                    <td className="px-2 text-right tabular-nums">{round(made.suggestion.before.totals[i])}</td>
                    <td className="px-2 text-right font-medium tabular-nums">{round(next)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {made.suggestion.kept.map((k) => (
            <p key={k} className="text-muted-foreground">
              {k}
            </p>
          ))}
          <Button size="sm" disabled={busy} onClick={() => void keep(made)}>
            Add as a new schedule
          </Button>
          <p className="text-xs text-muted-foreground">
            {schedule.name} stays as it is. A good arrangement, found by trying moves and swaps, not a proven best one.
          </p>
        </section>
      )}
    </Opens>
  )
}
