import { useEffect, useState } from 'react'
import {
  History,
  CalendarDays,
  FileCheck2,
  FileText,
  PencilLine,
  Trees,
  ClipboardList,
  Flag,
  ChevronRight,
  Plus,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FormField, FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { InlineAlert } from '@/components/ui/map-panels'
import { CaseReview } from '@/components/legal/CaseReview'
import { scopeInstruments } from '@/lib/legal/review/scopes'
import { shapeSignature } from '@/lib/geo/shapeSignature'
import { cn } from '@/lib/utils'
import { releaseKey, type Pack } from '../../../../packages/legal-rules/src/contract'
import { covers } from '@/lib/legal/review/releaseHistory'
import { type Block, type Plan, entryOf, shapeOf } from '../plan'
import { saveHistory } from '../edits'
import { recordIdsOf } from '../acquire/record'
import {
  historyContext,
  phases,
  phaseNames,
  prompts,
  chronology,
  newEvent,
  type Phase,
  type HistoryEntry,
} from './history'
import { HistoricalLandscape } from './HistoricalLandscape'
import { HistoryRoutes } from './HistoryRoutes'

type Props = {
  onHistoryOpenChange?: (open: boolean) => void
  plan: Plan
  block: Block
  library: Pack[]
  edit: (change: (p: Plan) => Plan) => void
}
const icons = {
  planning: PencilLine,
  application: FileText,
  approval: FileCheck2,
  start: Trees,
  end: Flag,
  reporting: ClipboardList,
}
const activeView = 'bg-info font-semibold text-background shadow-sm'
const views = [
  { value: 'routes', label: 'Pathways', activeClassName: activeView },
  { value: 'landscape', label: 'Landscape', activeClassName: activeView },
  { value: 'review', label: 'Legal review', activeClassName: activeView },
] as const
type View = (typeof views)[number]['value']
const scopes = scopeInstruments('block')
const dayLabel = (date: string) =>
  new Intl.DateTimeFormat('en-CA', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(date + 'T00:00:00Z'),
  )

export function HistoryDialog({ onHistoryOpenChange, plan, block, library, edit }: Props) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open || !onHistoryOpenChange) return
    onHistoryOpenChange(true)
    return () => onHistoryOpenChange(false)
  }, [onHistoryOpenChange, open])
  const records = (plan.history ?? []).filter((e) => e.block === block.id && e.schedule === plan.reviewSchedule)
  const context = historyContext(plan, block)
  const events = records.filter((e) => e.context === context)
  const [phase, setPhase] = useState<Phase>(
    events.find((e) => e.phase === 'approval')?.phase ?? events[0]?.phase ?? 'planning',
  )
  const [view, setView] = useState<View>('routes')
  const [editing, setEditing] = useState(false)
  const entry = events.find((e) => e.phase === phase)
  const schedule = plan.schedules.find((s) => s.id === plan.reviewSchedule)
  const footprint = shapeSignature(shapeOf(block, entryOf(plan, plan.reviewSchedule, block.id)).geometry)
  const warnings = chronology(events)
  const ids = recordIdsOf(plan, block.id)
  const save = (item: HistoryEntry) => edit((p) => saveHistory(p, item))
  const issues =
    entry?.review.selected.flatMap((key) => {
      const release = library.find((p) => releaseKey(p) === key)
      return release && covers(release, entry.review.date) ? [] : [release?.title ?? key]
    }) ?? []
  return (
    <DialogShell
      title="Historical review"
      eyebrow={block.name + ' · ' + schedule?.name}
      subtitle="Review the law and evidence as of each date."
      size="xl"
      expandable
      open={open}
      onOpenChange={setOpen}
      className="workspace-sm:h-[min(90dvh,56rem)] workspace-sm:max-w-6xl"
      bodyClassName="bg-map-surround text-sm"
      contentProps={{ 'data-testid': 'history-dialog' }}
      trigger={
        <Button
          variant="outline"
          className="w-full justify-start border-info-border bg-info-surface text-info-foreground"
          data-testid="history-open"
        >
          <History className="size-4" />
          Historical review <span className="ml-auto text-xs text-muted-foreground">{events.length} / 6 dates</span>
          <ChevronRight className="size-4" />
        </Button>
      }
    >
      {open && (
        <div className="grid min-w-0 gap-3 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-5">
          <aside className="min-w-0 md:sticky md:top-0 md:self-start">
            <div className="flex items-center justify-between pb-2 text-xs font-semibold uppercase tracking-wide text-info-foreground">
              Timeline <span className="font-medium normal-case tracking-normal">{events.length} of 6 dates</span>
            </div>
            <nav aria-label="Review events" className="grid grid-cols-3 gap-1.5 md:grid-cols-1 md:gap-2">
              {phases.map((id) => {
                const event = events.find((e) => e.phase === id)
                const Icon = icons[id]
                return (
                  <button
                    type="button"
                    key={id}
                    data-phase={id}
                    aria-pressed={id === phase}
                    onClick={() => {
                      setPhase(id)
                      setEditing(false)
                    }}
                    className={cn(
                      'group flex min-w-0 flex-col items-center gap-0.5 rounded-lg border px-1 py-2 text-left transition-colors focus-visible:outline-info md:flex-row md:gap-3 md:p-3',
                      id === phase
                        ? 'border-info bg-info text-background shadow-sm'
                        : 'border-border bg-background hover:border-info hover:bg-info-surface',
                    )}
                  >
                    <span
                      className={cn(
                        'grid size-6 shrink-0 place-items-center rounded-full md:size-8',
                        id === phase
                          ? 'bg-background/15 text-background'
                          : event
                            ? 'bg-info-surface text-info'
                            : 'border border-dashed border-muted-foreground text-muted-foreground',
                      )}
                    >
                      <Icon className="size-3.5" aria-hidden />
                    </span>
                    <span className="min-w-0 text-center md:text-left">
                      <span className="block text-xs font-semibold md:text-sm">{phaseNames[id]}</span>
                      <span
                        className={cn(
                          'block text-2xs tabular-nums md:text-xs',
                          id === phase ? 'text-background' : 'text-foreground/75',
                        )}
                      >
                        {event ? dayLabel(event.review.date) : 'Add date'}
                      </span>
                    </span>
                  </button>
                )
              })}
            </nav>
            <p className="mt-4 hidden border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground md:block">
              Saved with this block, footprint and schedule. Map years stay separate.
            </p>
            {records.length > events.length && (
              <p className="text-xs text-warning">
                Earlier layout records are preserved in the plan. Their evidence is withheld here.
              </p>
            )}
          </aside>
          <div className="min-w-0 space-y-3">
            {warnings.map((w) => (
              <InlineAlert tone="warning" key={w}>
                {w}
              </InlineAlert>
            ))}
            <section className="space-y-2 rounded-xl border border-border bg-background p-3 shadow-sm md:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
                  {phaseNames[phase]}{' '}
                  {entry && (
                    <span className="text-sm font-medium text-info-foreground">· {dayLabel(entry.review.date)}</span>
                  )}
                </h2>
                {entry && !editing && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-info-border text-info-foreground hover:bg-info-surface"
                    onClick={() => setEditing(true)}
                  >
                    <CalendarDays className="size-4" />
                    Edit record
                  </Button>
                )}
              </div>
              {!editing && entry && (
                <div className="space-y-2 text-xs leading-relaxed text-foreground/80">
                  <p className="break-words">
                    <strong className="text-foreground">Source</strong> &nbsp; {entry.source ?? 'Reference needed'}
                  </p>
                  {entry.note && <p className="whitespace-pre-wrap break-words text-foreground">{entry.note}</p>}
                  <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
                    {issues.length ? (
                      <details>
                        <summary className="cursor-pointer text-warning-foreground">
                          <Badge tone="warning">
                            {issues.length} {issues.length === 1 ? 'instrument' : 'instruments'} without date coverage
                          </Badge>
                        </summary>
                        <ul className="list-disc pl-4 py-2">
                          {issues.map((label) => (
                            <li key={label}>{label}</li>
                          ))}
                        </ul>
                      </details>
                    ) : (
                      <Badge tone="info">
                        {entry.review.selected.length ? 'Selected releases cover this date' : 'No releases selected'}
                      </Badge>
                    )}
                    <span className="text-foreground/75">{prompts[phase]}</span>
                  </div>
                </div>
              )}
            </section>
            {!entry || editing ? (
              <EventForm
                key={phase}
                phase={phase}
                entry={entry}
                permit={ids.permitIssued}
                cancel={() => setEditing(false)}
                onSave={(day, source, note) => {
                  const record = entry && entry.review.date === day ? entry : newEvent(plan, block, phase, day, library)
                  save({ ...record, source, note })
                  setEditing(false)
                }}
                onRemove={() => {
                  if (entry) edit((p) => saveHistory(p, entry, true))
                  setEditing(false)
                }}
              />
            ) : (
              <>
                <SegmentedControl<View>
                  label="History view"
                  className="border border-info-border bg-background p-1 shadow-sm [&_button]:min-h-9 [&_button]:px-1 [&_button[aria-pressed=false]]:text-info-foreground"
                  options={views}
                  value={view}
                  onChange={setView}
                  variant="solid"
                  size="sm"
                />
                <div key={phase + entry.review.date}>
                  {view === 'routes' && (
                    <HistoryRoutes
                      plan={plan}
                      entry={entry}
                      library={library}
                      onReview={() => setView('review')}
                      save={save}
                    />
                  )}
                  {view === 'landscape' && (
                    <HistoricalLandscape plan={plan} entry={entry} events={events} library={library} save={save} />
                  )}
                  {view === 'review' && (
                    <CaseReview
                      library={library}
                      instruments={scopes}
                      review={entry.review}
                      measures={[]}
                      measurements={[]}
                      approvalFootprint={footprint}
                      fixedDate
                      caseLabel={phaseNames[phase]}
                      defaultView="todo"
                      dateNote="Edit the event to change its date."
                      onChange={(review) => {
                        if (review.date === entry.review.date) save({ ...entry, review })
                      }}
                      testId="event-review"
                    />
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </DialogShell>
  )
}

function EventForm({
  phase,
  entry,
  permit,
  onSave,
  onRemove,
  cancel,
}: {
  phase: Phase
  entry?: HistoryEntry
  permit?: string
  onSave: (day: string, source?: string, note?: string) => void
  onRemove: () => void
  cancel: () => void
}) {
  const [date, setDate] = useState(entry?.review.date ?? '')
  const [remove, setRemove] = useState(false)
  const changed = !!entry && date !== entry.review.date
  return (
    <form
      className="space-y-4 rounded-lg border border-border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        if (remove) {
          onRemove()
          return
        }
        onSave(date, String(form.get('source')).trim() || undefined, String(form.get('note')).trim() || undefined)
      }}
    >
      <p className="leading-relaxed text-muted-foreground">{prompts[phase]}</p>
      <FormField label={phaseNames[phase] + ' date'}>
        <input
          type="date"
          min="1600-01-01"
          max="2250-12-31"
          required
          className={FORM_INPUT_CLASS}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </FormField>
      {phase === 'approval' && permit && (
        <Button type="button" size="sm" variant="outline" onClick={() => setDate(permit)}>
          Use recorded permit issue · {permit}
        </Button>
      )}
      <FormField label="Record reference">
        <input
          name="source"
          maxLength={2000}
          className={FORM_INPUT_CLASS}
          defaultValue={entry?.source}
          placeholder="File, decision or dated survey"
        />
      </FormField>
      <FormField label="What was known then?">
        <textarea
          name="note"
          rows={3}
          maxLength={20000}
          defaultValue={entry?.note}
          className={FORM_INPUT_CLASS}
          placeholder="Alternatives considered, constraints and missing records"
        />
      </FormField>
      {(changed || remove) && (
        <label className="flex items-start gap-2 text-warning">
          <input type="checkbox" className="mt-1" required key={String(remove)} />
          {remove
            ? 'Remove this event, its answers and inventory from the plan.'
            : 'Changing this date clears this event’s answers, claims and inventory. Start a fresh case.'}
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit">
          {!entry && <Plus className="size-4" />}
          {remove ? 'Confirm removal' : entry ? 'Save record' : 'Add event'}
        </Button>
        {entry && (
          <>
            <Button type="button" variant="outline" onClick={cancel}>
              Cancel
            </Button>
            {!remove && (
              <Button type="button" variant="ghost" onClick={() => setRemove(true)}>
                Remove event
              </Button>
            )}
          </>
        )}
      </div>
      {!entry && (
        <p className="text-xs text-muted-foreground">
          If the day is unknown, leave it blank and select a different stage.
        </p>
      )}
    </form>
  )
}
