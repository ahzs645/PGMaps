import { useEffect, useMemo, useRef, useState } from 'react'
import { Atom, AsyncResult } from 'effect/reactivity'
import { FlaskConical, RotateCcw, BookmarkPlus } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FormField, FORM_INPUT_CLASS, SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { failureText, settledSuccess } from '@/lib/state/results'
import { baselineFootprintId, periodYears, type Plan } from '../plan'
import { scheduleProject } from '../planAnalysis'
import { labRunAtom } from '../state/patchLab'
import { presets, readPresets, problem, type Rules, type Preset } from './methods'
import { Results } from './Results'
import { Variables } from './Variables'

type Props = { plan: Plan; shown: { schedule: string; year: number } }
const storage = 'pgmaps-block-planning-patch-methods-v1'
function load() {
  try {
    return readPresets(JSON.parse(localStorage.getItem(storage) ?? '[]'))
  } catch {
    return []
  }
}

export function PatchLabButton({ plan, shown }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <DialogShell
      title="Patch Lab"
      eyebrow="Block planning · Compare"
      size="xl"
      expandable
      open={open}
      onOpenChange={setOpen}
      subtitle="Experiment on this plan. Your schedules, planner calculation and review stay unchanged."
      trigger={
        <Button variant="outline" size="sm">
          <FlaskConical />
          Open Patch Lab
        </Button>
      }
    >
      {open && <PatchLab plan={plan} shown={shown} />}
    </DialogShell>
  )
}

export function PatchLab({ plan, shown }: Props) {
  const [saved, setSaved] = useState(load)
  const [base, setBase] = useState(0)
  const [choice, setChoice] = useState(2)
  const [draft, setDraft] = useState<Rules | null>(null)
  const results = useRef<HTMLElement>(null)
  const [through, setThrough] = useState<number | null>(null)
  const [basis, setBasis] = useState<string>()
  const [name, setName] = useState('')
  const [notice, setNotice] = useState('')
  const [pasted, setPasted] = useState('')
  const [schedule, setSchedule] = useState(shown.schedule)
  const [year, setYear] = useState(shown.year)
  const options = [...presets, ...saved]
  const source = presets[choice]
  const reference = options[base].rules
  const trial = draft ?? options[choice].rules
  const provenance = basis ?? options[choice].basis ?? source?.source ?? options[choice].name
  const partial = trial.method === 'staged' && through !== null && through < trial.stages.length
  const preview = useMemo(
    () => (partial ? { ...trial, stages: trial.stages.slice(0, through!) } : trial),
    [partial, trial, through],
  )
  const error = problem(trial)
  const [run, calculate] = useOwnedRun(labRunAtom)
  const running = AsyncResult.isWaiting(run)
  const input = useMemo(
    () => ({
      project: scheduleProject(plan, schedule),
      kinds: Object.fromEntries(plan.baseline.map((d) => [baselineFootprintId(d.id), d.kind])),
      year,
      reference,
      trial: preview,
    }),
    [plan, schedule, year, reference, preview],
  )
  const small = useMemo(
    () => input.project.features.length <= 50 && JSON.stringify(input.project).length <= 150000,
    [input],
  )
  const [asked, setAsked] = useState<typeof input>()
  const current = asked === input
  const answer = current ? settledSuccess(run) : undefined
  const failed = current ? failureText(run, 'The trial failed.') : null
  useEffect(() => {
    if (small && !error) {
      calculate(input)
      setAsked(input)
    } else calculate(Atom.Reset)
  }, [calculate, input, small, error])
  function choose(i: number) {
    setBasis(undefined)
    setThrough(null)
    setChoice(i)
    setDraft(null)
    setName('')
    setNotice('')
    setPasted('')
  }
  function change(part: Partial<Rules>) {
    if (part.method || (part.stages?.length !== undefined && part.stages.length !== trial.stages.length))
      setThrough(null)
    setDraft({ ...trial, ...part })
    setNotice('')
  }
  function store(next: Preset[]) {
    try {
      localStorage.setItem(storage, JSON.stringify(next))
      setSaved(next)
      return true
    } catch {
      setNotice('This browser could not save the preset. Copy the rules below to keep them.')
      return false
    }
  }
  function save() {
    if (!name.trim() || error) return
    if (options.some((p) => p.name.toLowerCase() === name.trim().toLowerCase())) {
      setNotice('Choose a new name to keep both presets.')
      return
    }
    if (store([...saved, { name: name.trim(), rules: trial, basis: provenance }])) {
      choose(options.length)
      setNotice('Saved in this browser.')
    }
  }
  function remove() {
    if (source || !store(saved.filter((_, i) => i + presets.length !== choice))) return
    setBase(base === choice ? 0 : base > choice ? base - 1 : base)
    choose(2)
  }
  function paste() {
    try {
      const value = JSON.parse(pasted)
      if (value.format !== 'pgmaps-patch-method/v1') throw Error()
      const [p] = readPresets([value])
      setBasis(p.basis ?? p.name)
      setThrough(null)
      setDraft(p.rules)
      setName(p.name)
      setNotice('Rules loaded as a custom draft.')
    } catch {
      setNotice('Paste a valid Patch Lab preset with increasing breaks and valid ages.')
    }
  }
  const methods = options.map((p, i) => (
    <option key={i} value={String(i)}>
      {i >= presets.length ? 'My presets · ' : ''}
      {p.name}
    </option>
  ))
  return (
    <div className="min-w-0 space-y-4 text-sm" data-testid="patch-lab">
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(5rem,1fr)] gap-3">
        <SelectField label="Schedule" value={schedule} onValueChange={setSchedule}>
          {plan.schedules.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="Year" value={String(year)} onValueChange={(v) => setYear(Number(v))}>
          {periodYears(plan.area.startYear).map((y) => (
            <option key={y} value={String(y)}>
              {y}
            </option>
          ))}
        </SelectField>
      </div>
      <div className="grid min-w-0 gap-5 md:grid-cols-[minmax(18rem,2fr)_minmax(0,3fr)]">
        <section className="min-w-0 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">Trial method</h3>
            <Button size="xs" variant="ghost" disabled={!draft} onClick={() => choose(choice)}>
              <RotateCcw />
              Reset
            </Button>
          </div>
          <SelectField label="Start from a preset" value={String(choice)} onValueChange={(v) => choose(Number(v))}>
            {methods}
          </SelectField>
          <div className="text-xs text-muted-foreground">
            {draft ? (
              <strong className="text-primary">Custom draft · Changes apply only to this trial.</strong>
            ) : source ? (
              <>
                {source.note}{' '}
                {source.url && (
                  <a href={source.url} target="_blank" rel="noreferrer" className="underline">
                    {source.source}
                  </a>
                )}
              </>
            ) : (
              'Custom preset saved in this browser.'
            )}
          </div>
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <FormField label="New preset name">
                <input
                  className={FORM_INPUT_CLASS}
                  maxLength={80}
                  placeholder="Name this method"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value)
                    setNotice('')
                  }}
                />
              </FormField>
            </div>
            <Button size="field" variant="outline" onClick={save} disabled={!!error || !name.trim()}>
              <BookmarkPlus />
              Save copy
            </Button>
          </div>
          <details className="text-xs">
            <summary className="cursor-pointer">Source or rationale</summary>
            <FormField label="Keep with my copy">
              <input
                className={FORM_INPUT_CLASS}
                maxLength={400}
                value={provenance}
                onChange={(e) => setBasis(e.target.value)}
              />
            </FormField>
          </details>
          {!source && (
            <Button size="xs" variant="outline" onClick={remove}>
              Remove saved preset
            </Button>
          )}
          <div className="flex items-center gap-2">
            <CopyButton
              className={buttonVariants({ size: 'xs', variant: 'outline' })}
              disabled={!!error}
              text={JSON.stringify(
                {
                  format: 'pgmaps-patch-method/v1',
                  name: name.trim() || (draft ? 'Custom method' : options[choice].name),
                  rules: trial,
                  basis: provenance,
                },
                null,
                2,
              )}
            >
              Copy rules
            </CopyButton>
            <details className="min-w-0 flex-1 text-xs">
              <summary className="cursor-pointer">Paste rules</summary>
              <textarea
                aria-label="Preset JSON"
                className="mt-2 w-full rounded-md border bg-background p-2"
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
              />
              <Button size="xs" variant="secondary" onClick={paste}>
                Load draft
              </Button>
            </details>
          </div>
          {notice && (
            <p className="text-xs" role="status">
              {notice}
            </p>
          )}
          <div className="flex items-center justify-between border-t pt-3">
            <h3 className="font-semibold">Variables</h3>
            <Button size="xs" variant="outline" className="md:hidden" onClick={() => results.current?.scrollIntoView()}>
              Jump to results
            </Button>
          </div>
          <Variables rules={trial} edit={change} />
        </section>
        <section ref={results} className="min-w-0 space-y-3 md:sticky md:top-0 md:self-start">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">Compare methods</h3>
            {running ? (
              <Button size="xs" variant="outline" onClick={() => calculate(Atom.Reset)}>
                Cancel
              </Button>
            ) : (
              <Button
                size="xs"
                disabled={!!error}
                onClick={() => {
                  calculate(input)
                  setAsked(input)
                }}
              >
                {answer ? 'Run again' : 'Run comparison'}
              </Button>
            )}
          </div>
          <SelectField label="Reference preset" value={String(base)} onValueChange={(v) => setBase(Number(v))}>
            {methods}
          </SelectField>
          <p className="text-2xs text-muted-foreground">
            Reference · {reference.minAge}–{reference.maxAge} years ·{' '}
            {{ all: 'all disturbances', harvest: 'harvests only', 'no-fire': 'fires excluded' }[reference.inputs]} ·{' '}
            {reference.method === 'touch'
              ? 'touching only'
              : reference.stages.map((s) => s.buffer * 2).join(' / ') + ' m joins'}{' '}
            · {reference.size === 'young' ? 'young area' : 'merged shape'}.
          </p>
          {trial.method === 'staged' && trial.stages.length > 1 && (
            <SelectField
              label="Preview trial through"
              value={partial ? String(through) : 'all'}
              onValueChange={(v) => setThrough(v === 'all' ? null : Number(v))}
            >
              <option value="all">All stages</option>
              {trial.stages.slice(0, -1).map((stage, i) => (
                <option key={i} value={String(i + 1)}>
                  Stage {i + 1} · {stage.buffer * 2} m
                </option>
              ))}
            </SelectField>
          )}
          {partial && (
            <p className="text-xs font-medium text-warning">
              Preview stops after stage {through}. Saving or copying keeps the full rule set.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Both methods use {plan.schedules.find((s) => s.id === schedule)?.name} in {year}.{' '}
            {input.project.countWithin
              ? 'Only hectares inside the reporting unit count.'
              : 'All supplied hectares count.'}
          </p>
          {plan.area.baselineRead &&
            plan.area.baselineRead.fromYear > year - Math.max(reference.maxAge, trial.maxAge) && (
              <InlineAlert tone="warning">
                The baseline starts in {plan.area.baselineRead.fromYear}. Older eligible records may be missing.
              </InlineAlert>
            )}
          {error || failed ? (
            <InlineAlert tone="error">{error ?? failed}</InlineAlert>
          ) : running ? (
            <InlineAlert loading>Grouping the footprints…</InlineAlert>
          ) : answer ? (
            <Results plan={plan} result={answer} reference={reference} trial={preview} />
          ) : (
            <p className="text-xs">
              Run the comparison to see both distributions. Large plans can take several minutes.
            </p>
          )}
          <p className="border-t pt-2 text-2xs text-muted-foreground">
            Ages include both endpoints. Scheduled blocks count as harvests. Gaps never add young hectares. Trial rules
            remain separate from Table 7 findings and the planning index.
          </p>
        </section>
      </div>
    </div>
  )
}
