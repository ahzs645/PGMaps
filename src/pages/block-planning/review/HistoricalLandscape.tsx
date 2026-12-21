import { ArchivePanel } from './ArchivePanel'
import { useState } from 'react'
import { CalendarClock, FilePlus2, Trees, ChartColumn } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FormField, FORM_INPUT_CLASS, SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import type { Pack } from '../../../../packages/legal-rules/src/contract'
import type { Plan } from '../plan'
import { unitsOf } from '../oldForest/units'
import { orderOn, reconstruct, snapshotSchema, type Snapshot, type HistoryEntry } from './history'
const number = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 })
const labels = ['< 50 ha', '51–100 ha', '101–1,000 ha', '> 1,000 ha']
const stock = ['Land base', 'Old forest', 'Old interior']
const area = (v: number) => number.format(v) + ' ha'

/** Compare a recorded value with a reference. Unknowns stay blank in both text and chart. */
function Comparison({
  name,
  observed,
  target,
  prior,
  max,
  unit,
}: {
  name: string
  observed?: number
  target: number
  prior?: number
  max: number
  unit: string
}) {
  const format = (n: number) => number.format(n) + unit
  const loc = (n: number) => (100 * n) / max + '%'
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
        <strong>{name}</strong>
        <span className="tabular-nums">
          {prior !== undefined && <span className="text-muted-foreground">{format(prior)} → </span>}
          {observed === undefined ? 'Unknown' : format(observed)}{' '}
          <span className="text-muted-foreground">/ target {format(target)}</span>
        </span>
      </div>
      <div aria-hidden className="relative mx-1 h-2 rounded-full bg-muted-foreground/15">
        {observed !== undefined && (
          <div className="absolute inset-y-0 left-0 rounded-full bg-chart-2" style={{ width: loc(observed) }} />
        )}
        {prior !== undefined && (
          <span
            className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-foreground bg-background"
            style={{ left: loc(prior) }}
          />
        )}
        <span
          className="absolute -top-1 h-4 w-0.5 bg-foreground ring-1 ring-background"
          style={{ left: loc(target) }}
        />
      </div>
      {unit === ' ha' && observed !== undefined && (
        <p
          className={
            observed < target
              ? 'text-xs font-semibold text-warning-foreground'
              : 'text-xs font-semibold text-info-foreground'
          }
        >
          {Math.abs(observed - target) < 1e-6
            ? 'At target'
            : format(Math.abs(observed - target)) + (observed < target ? ' below target' : ' above target')}
        </p>
      )}
    </div>
  )
}
interface Props {
  plan: Plan
  entry: HistoryEntry
  events: HistoryEntry[]
  library: Pack[]
  save: (item: HistoryEntry) => void
}

export function HistoricalLandscape(props: Props) {
  if (!orderOn(props.entry.review.date, props.library))
    return (
      <InlineAlert tone="warning">
        No Prince George order release covers {props.entry.review.date}. Check the earlier instruments and transition
        records.
      </InlineAlert>
    )
  return (
    <div className="space-y-4">
      <ArchivePanel {...props} />
      <RecordedLandscape {...props} />
    </div>
  )
}

function RecordedLandscape({ plan, entry, events, save }: Props) {
  const [form, setForm] = useState(false)
  const { district, ndu } = plan.area
  const date = entry.review.date
  const { excluded, old, unit, required, requiredInterior, young, before, delta } = reconstruct(
    events,
    date,
    district,
    ndu,
  )
  if (!district || !ndu)
    return (
      <InlineAlert tone="info">
        Set the historic district and natural disturbance sub-unit in Area before comparing the Prince George targets.
      </InlineAlert>
    )
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold">
            Recorded figures · {district} · {ndu}
          </h3>
          <p className="text-xs text-foreground/75">
            Reviewer entries available by {date} · verify order scope separately
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="border-info-border bg-background text-info-foreground hover:bg-info-surface"
          onClick={() => setForm(!form)}
        >
          <FilePlus2 className="size-4" />
          {form ? 'Close entry' : entry.snapshot ? 'Edit snapshot' : 'Add snapshot'}
        </Button>
      </div>
      {form && (
        <SnapshotForm
          district={district}
          item={entry.snapshot}
          save={(snapshot) => {
            save({ ...entry, snapshot })
            setForm(false)
          }}
        />
      )}
      {excluded > 0 && (
        <p className="flex gap-2 rounded-lg border border-info-border bg-info-surface p-3 text-xs text-info-foreground">
          <CalendarClock className="size-4 shrink-0 text-info" />
          {excluded} later {excluded === 1 ? 'snapshot is' : 'snapshots are'} withheld. Only measurements observed and
          available by this date count.
        </p>
      )}
      {(old || young) && (
        <>
          <div className="grid min-w-0 gap-3 lg:grid-cols-2">
            <section className="min-w-0 space-y-3 rounded-xl border border-border bg-background p-4 shadow-sm">
              <h3 className="flex items-center gap-2 font-semibold">
                <Trees className="size-4 text-chart-2" />A / B · Old forest
              </h3>
              {old && unit && required !== null && requiredInterior !== null ? (
                <>
                  <p className="text-xs text-foreground/75">
                    {unit.unit} · {area(old.cflb!)} Crown forest land base
                  </p>
                  <Comparison
                    name="Old"
                    observed={old.old}
                    target={required}
                    max={Math.max(required, old.old!) * 1.1}
                    unit=" ha"
                  />
                  <Comparison
                    name="Interior"
                    observed={old.interior}
                    target={requiredInterior}
                    max={Math.max(requiredInterior, old.interior ?? 0) * 1.1}
                    unit=" ha"
                  />
                  <p className="text-xs leading-relaxed">
                    A requires {unit.oldPercent}% of the land base. B requires {unit.interiorPercent}% of that
                    requirement as interior.
                  </p>
                  <p className="text-xs text-foreground/75">
                    Check edge buffers, age, tenure and reserve treatment. For a shortfall, review D.1–4 and the D.5(a)
                    recruitment strategy.
                  </p>
                  <Provenance s={old} />
                </>
              ) : (
                <p className="text-xs leading-relaxed text-foreground/75">
                  No eligible mBEC inventory. Enter the Crown forest land base, old forest and interior hectares from a
                  dated unit analysis. Leave unmeasured interior blank.
                </p>
              )}
            </section>
            <section className="min-w-0 space-y-3 rounded-xl border border-border bg-background p-4 shadow-sm">
              <h3 className="flex items-center gap-2 font-semibold">
                <ChartColumn className="size-4 text-chart-2" />C · Young forest patches
              </h3>
              {young ? (
                <>
                  <p className="text-xs text-foreground/75">{area(young.total)} across the reporting unit · Table 7</p>
                  {young.classes.map((c, i) => (
                    <Comparison
                      key={labels[i]}
                      name={labels[i]}
                      observed={c.percent}
                      prior={before?.classes[i].percent}
                      target={c.target}
                      unit="%"
                      max={100}
                    />
                  ))}
                  <p className="text-xs leading-relaxed">
                    {delta === null
                      ? 'Add an earlier snapshot using the same method to measure change.'
                      : Math.abs(delta) < 1e-6
                        ? 'No change in summed distance.'
                        : `Summed distance moved ${number.format(Math.abs(delta))} points ${delta < 0 ? 'closer to' : 'farther from'} the targets.`}{' '}
                    Review D.5(b) separately.
                  </p>
                  <Provenance s={young.snapshot} />
                  {before && <Provenance s={before.snapshot} />}
                </>
              ) : (
                <p className="text-xs leading-relaxed text-foreground/75">
                  No complete, positive patch distribution for this date. Use whole landscape areas for the four
                  classes. One block cannot establish a trend.
                </p>
              )}
            </section>
          </div>
          <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-2">
              <span className="h-2 w-5 rounded bg-chart-2" />
              Observed
            </span>
            <span className="flex items-center gap-2">
              <span className="h-3 w-0.5 bg-foreground" />
              Order target
            </span>
            {before && <span>○ Prior observation</span>}
          </div>
          <p className="text-xs leading-relaxed text-foreground/75">
            These comparisons use reviewer entries only. The comparison excludes present-day map layers and schedule
            projections. It supplies no legal answers.
          </p>
        </>
      )}
    </div>
  )
}

function Provenance({ s }: { s: Snapshot }) {
  return (
    <div className="break-words border-t border-border pt-2 text-xs text-muted-foreground">
      <strong>{s.observed}</strong> · available {s.available}
      <br />
      {s.source} · {s.method}
    </div>
  )
}

function SnapshotForm({ district, item, save }: { district: string; item?: Snapshot; save: (s: Snapshot) => void }) {
  const [unit, setUnit] = useState(item?.unit ?? '')
  const [error, setError] = useState('')
  const units = unitsOf(district)
  return (
    <form
      className="space-y-3 rounded-xl border border-border bg-background p-4 text-xs"
      onSubmit={(e) => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        const value = (key: string) => (data.get(key) ? Number(data.get(key)) : undefined)
        const patches = labels.map((_, i) => value('bin' + i))
        const first = snapshotSchema.safeParse({
          observed: data.get('observed'),
          available: data.get('available'),
          source: data.get('source'),
          method: data.get('method'),
          unit: unit || undefined,
          cflb: value('cflb'),
          old: value('old'),
          interior: value('interior'),
          patches: patches.some((x) => x !== undefined) ? patches : undefined,
        })
        if (!first.success) {
          setError(first.error.issues[0].message)
          return
        }
        save(first.data)
      }}
    >
      <h3 className="font-semibold">Archived landscape figures</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        <FormField label="Observed on">
          <input className={FORM_INPUT_CLASS} name="observed" type="date" required defaultValue={item?.observed} />
        </FormField>
        <FormField label="First available">
          <input className={FORM_INPUT_CLASS} name="available" type="date" required defaultValue={item?.available} />
        </FormField>
        <FormField label="Source and version">
          <input className={FORM_INPUT_CLASS} name="source" required maxLength={2000} defaultValue={item?.source} />
        </FormField>
        <FormField label="Analysis method">
          <input className={FORM_INPUT_CLASS} name="method" required maxLength={2000} defaultValue={item?.method} />
        </FormField>
      </div>
      <SelectField label="Merged BEC unit for A and B" value={unit} onValueChange={setUnit}>
        <option value="">No old forest data</option>
        {units.map((u) => (
          <option key={u.unit} value={u.unit}>
            {u.unit} · {u.becAsPrinted}
          </option>
        ))}
      </SelectField>
      <div className="grid grid-cols-3 gap-2">
        {(['cflb', 'old', 'interior'] as const).map((k, i) => (
          <FormField key={k} label={stock[i] + ' (ha)'}>
            <input className={FORM_INPUT_CLASS} name={k} type="number" min="0" step="any" defaultValue={item?.[k]} />
          </FormField>
        ))}
      </div>
      <p className="font-medium">Young forest area in each patch class (ha)</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {labels.map((l, i) => (
          <FormField key={l} label={l}>
            <input
              className={FORM_INPUT_CLASS}
              name={'bin' + i}
              type="number"
              min="0"
              step="any"
              defaultValue={item?.patches?.[i]}
            />
          </FormField>
        ))}
      </div>
      {error && <InlineAlert tone="warning">{error}</InlineAlert>}
      <Button size="sm" type="submit">
        Save snapshot
      </Button>
    </form>
  )
}
