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

/** A name no schedule has yet, so a second suggestion can be told from the first. */
function suggestedName(plan: Plan, group: string) {
  const base = `Suggested · ${group}`.slice(0, 74)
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
  const [start, setStart] = useState(String(Math.max(plan.area.startYear, group.from ?? 0)))
  const [years, setYears] = useState(String(mine.spread))
  const [even, setEven] = useState<'volume' | 'area'>(mine.even)
  const [ceiling, setCeiling] = useState(String(mine.ceiling ?? ''))
  const [made, setMade] = useState<{ suggestion: Suggestion; start: number; even: 'volume' | 'area' } | null>(null)
  const [failure, setFailure] = useState('')
  const count = group.blockIds.filter((id) => movable(plan, scheduleId, id)).length
  const schedule = plan.schedules.find((s) => s.id === scheduleId)!
  function suggest() {
    setFailure('')
    setMade(null)
    try {
      const limit = ceiling.trim() === '' ? undefined : Number(ceiling)
      if (limit !== undefined && !(limit > 0 && limit <= 100)) throw Error('Enter a watershed ceiling from 1 to 100%.')
      setMade({
        start: Number(start),
        even,
        suggestion: suggestYears({
          plan,
          scheduleId,
          blockIds: group.blockIds,
          start: Number(start),
          years: Number(years),
          even,
          ceiling: limit,
          facts,
          assume: mine.assume,
          gap: planGaps(plan, scheduleId, mine.assume.beside),
        }),
      })
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Could not suggest years.')
    }
  }
  const keep = ({ suggestion }: NonNullable<typeof made>) => {
    const name = suggestedName(plan, group.label)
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
        then evens out what is cut each year. It checks opening sizes beside each other and clearing in each watershed.
        It does not weigh road cost, haul, views or mill demand.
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
      <Button size="sm" className="mt-3" disabled={!count} onClick={suggest}>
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
          <div className="grid gap-4 md:grid-cols-2">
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
