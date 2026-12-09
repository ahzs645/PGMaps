import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { FORM_INPUT_CLASS, FormField, StyledSelect } from '@/components/ui/form-field'
import {
  ACTIVITIES,
  DISTRICTS,
  LAND_STATUSES,
  MULTIPLE_DISTRICTS,
  PLAN_COVERAGE,
  PROPONENTS,
  TENURE_TYPES,
  parseProponent,
  type ApprovalCase,
  type ApprovalContext,
  type ApprovalRecord,
} from '@/lib/legal/review/approvalCase'
import { approvalReview } from '@/lib/legal/review/approvalRouting'

const PROFILE_KEY = 'pgmaps-forestry-proponent-default'
const options = (choices: Record<string, string>) => [
  { value: '', label: 'Choose…' },
  ...Object.entries(choices).map(([value, label]) => ({ value, label })),
]
const districtOptions = {
  ...Object.fromEntries(DISTRICTS.map((d) => [d.code, d.name])),
  [MULTIPLE_DISTRICTS]: 'Multiple districts',
}
const outcomes = { granted: 'Granted', refused: 'Refused' } as const

function Choice<T extends string>({
  label,
  choices,
  value,
  onChange,
}: {
  label: string
  choices: Record<T, string>
  value: T | undefined
  onChange: (value: T | undefined) => void
}) {
  return (
    <FormField label={label}>
      <StyledSelect
        aria-label={label}
        value={value ?? ''}
        options={options(choices)}
        onValueChange={(next) => onChange((next || undefined) as T | undefined)}
      />
    </FormField>
  )
}

function ApprovalEvidence({
  record,
  onChange,
}: {
  record: ApprovalRecord
  onChange: (record: ApprovalRecord) => void
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <Choice
        label="Recorded outcome"
        choices={outcomes}
        value={record.outcome}
        onChange={(outcome) => onChange({ ...record, outcome })}
      />
      <FormField label="Decision date">
        <input
          aria-label="Decision date"
          type="date"
          className={FORM_INPUT_CLASS}
          value={record.date ?? ''}
          onChange={(event) => onChange({ ...record, date: event.target.value || undefined })}
        />
      </FormField>
      {(
        [
          ['by', 'Issuing office', 160],
          ['reference', 'Decision reference', 250],
          ['area', 'Area or road segments covered', 500],
          ['conditions', 'Conditions', 1000],
        ] as const
      ).map(([field, label, maxLength]) => (
        <FormField key={field} label={label}>
          <input
            aria-label={label}
            className={FORM_INPUT_CLASS}
            maxLength={maxLength}
            value={record[field] ?? ''}
            onChange={(event) => onChange({ ...record, [field]: event.target.value })}
          />
        </FormField>
      ))}
    </div>
  )
}

const RECORDED = new Set(['Decision recorded', 'Refusal recorded'])

/** Whether the case holds anything entered here: a choice about the activity or a saved record. */
export const approvalHasEntries = (approval: ApprovalCase | undefined) =>
  !!approval &&
  (Object.values(approval.context).some((value) => value !== undefined && value !== '') ||
    Object.keys(approval.records ?? {}).length > 0)

/**
 * The folded row's one line: what is recorded, never more. Records first, by the route as it stands (a record to
 * recheck outranks the rest), then the route's pathways, then the choices alone.
 */
export function approvalSummary(approval: ApprovalCase | undefined, route: ReturnType<typeof approvalReview>) {
  if (!approval || !approvalHasEntries(approval)) return 'Not started'
  const { steps } = route
  const recheck = steps.filter((step) => step.status === 'Recheck recorded evidence').length
  if (recheck) return recheck === 1 ? 'Recheck recorded evidence' : `${recheck} records to recheck`
  const done = steps.filter((step) => RECORDED.has(step.status))
  if (steps.length && done.length === steps.length)
    return steps.length === 1 ? done[0].status : `Recorded on all ${steps.length} pathways`
  if (done.length) return `Recorded on ${done.length} of ${steps.length} pathways`
  if (steps.some((step) => step.status === 'Record incomplete')) return 'Record incomplete'
  if (Object.keys(approval.records ?? {}).length) return 'Earlier records kept'
  if (steps.length) return `${steps.length === 1 ? 'One pathway' : `${steps.length} pathways`} · evidence needed`
  return approval.context.proponent ? 'Proponent recorded' : 'Partly entered'
}

/**
 * Who carries the activity and the approvals its route needs, folded under one row whose summary says what is
 * recorded. It opens by itself when the case holds entries, and again when entries first appear; it never closes
 * itself.
 */
export function ApprovalReview({
  approval,
  date,
  footprint,
  onChange,
}: {
  approval?: ApprovalCase
  date: string
  footprint: string
  onChange: (approval: ApprovalCase) => void
}) {
  const [preference, setPreference] = useState(() => {
    try {
      return parseProponent(window.localStorage.getItem(PROFILE_KEY))
    } catch {
      return undefined
    }
  })
  const current: ApprovalCase = approval ?? { context: {} }
  const { context } = current
  const route = approvalReview(current, date, footprint)
  const editContext = (patch: Partial<ApprovalContext>) => onChange({ ...current, context: { ...context, ...patch } })
  const saveDefault = () => {
    if (!context.proponent) return
    try {
      window.localStorage.setItem(PROFILE_KEY, context.proponent)
      setPreference(context.proponent)
    } catch {
      /* The case can still be saved when browser preferences are unavailable. */
    }
  }
  const exemption = context.activity === 'practice-exemption' || context.activity === 'wildlife-exemption'
  const entered = approvalHasEntries(approval)
  const [open, setOpen] = useState(entered)
  const [wasEntered, setWasEntered] = useState(entered)
  if (entered !== wasEntered) {
    // Opens when entries appear (another case, an undo); emptied, it stays as the reviewer left it.
    setWasEntered(entered)
    if (entered) setOpen(true)
  }
  return (
    <DisclosureRow
      title="Proponent and approval pathways"
      summary={approvalSummary(approval, route)}
      open={open}
      onOpenChange={setOpen}
    >
      <section className="space-y-2 border-l border-border pl-2" aria-label="Proponent and approval pathways">
        <div className="grid gap-2 sm:grid-cols-2">
          <Choice
            label="Responsible party"
            choices={PROPONENTS}
            value={context.proponent}
            onChange={(proponent) => editContext({ proponent, timberSalesPlan: undefined })}
          />
          <Choice
            label="Activity to review"
            choices={ACTIVITIES}
            value={context.activity}
            onChange={(activity) => editContext({ activity })}
          />
          <Choice
            label="Land status"
            choices={LAND_STATUSES}
            value={context.land}
            onChange={(land) => editContext({ land })}
          />
          <Choice
            label="Tenure for this activity"
            choices={TENURE_TYPES}
            value={context.tenure}
            onChange={(tenure) => editContext({ tenure })}
          />
          <Choice
            label="Natural resource district"
            choices={districtOptions}
            value={context.district}
            onChange={(district) => editContext({ district })}
          />
          {exemption && context.proponent === 'timber-sale-holder' && (
            <Choice
              label="Area covered by the Timber Sales Manager’s FSP development unit or FOP?"
              choices={PLAN_COVERAGE}
              value={context.timberSalesPlan}
              onChange={(timberSalesPlan) => editContext({ timberSalesPlan })}
            />
          )}
        </div>
        <div className="flex flex-wrap gap-1">
          {preference && preference !== context.proponent && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => editContext({ proponent: preference, timberSalesPlan: undefined })}
            >
              Use saved default · {PROPONENTS[preference]}
            </Button>
          )}
          {context.proponent && context.proponent !== preference && (
            <Button type="button" size="sm" variant="ghost" onClick={saveDefault}>
              Save as my default
            </Button>
          )}
          {context.proponent && context.proponent === preference && (
            <span className="text-xs text-muted-foreground">Saved browser default</span>
          )}
        </div>
        <p className="text-xs" role="status">
          {route.confirm && <strong>Confirm authority. </strong>}
          {route.notice}
        </p>
        {route.steps.map((step) => {
          const saved = current.records?.[step.id]
          const save = (record: ApprovalRecord) =>
            onChange({ ...current, records: { ...current.records, [step.id]: { basis: route.basis, record } } })
          const stale = !!saved && saved.basis !== route.basis
          return (
            <DisclosureRow key={step.id} title={step.title} summary={`${step.authority} · ${step.status}`}>
              <div className="space-y-2 p-1 text-xs">
                <p role="status" className="text-muted-foreground">
                  {step.status}
                </p>
                <p>
                  <strong>{step.authority}</strong>
                </p>
                <p>{step.detail}</p>
                {step.waitingOnConsent && <p>Consent to apply is still outstanding in this review.</p>}
                <div className="flex flex-wrap gap-2">
                  <a className="underline" href={step.law.url} target="_blank" rel="noreferrer">
                    {step.law.label}
                  </a>
                  {step.matrix && (
                    <a className="underline" href={step.matrix.url} target="_blank" rel="noreferrer">
                      {step.matrix.label}
                    </a>
                  )}
                </div>
                {stale ? (
                  <div className="space-y-1">
                    <p>
                      Previous record {saved.record.reference || 'without a reference'}. Verify its coverage for the
                      current case before using it.
                    </p>
                    <Button type="button" size="sm" variant="outline" onClick={() => save(saved.record)}>
                      Confirm coverage for this case
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => save({ by: '' })}>
                      Enter a replacement record
                    </Button>
                  </div>
                ) : (
                  <ApprovalEvidence record={saved?.record ?? { by: '' }} onChange={save} />
                )}
              </div>
            </DisclosureRow>
          )
        })}
      </section>
    </DisclosureRow>
  )
}
