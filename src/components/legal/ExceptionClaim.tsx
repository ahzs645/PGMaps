import { lazy, Suspense } from 'react'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { FORM_INPUT_CLASS, FormField, StyledSelect } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { TextButton } from '@/components/ui/text-button'
import { exceptionKey } from '@/lib/legal/ruleQuotes'
import { claimEvidence, type ExceptionStanding } from '../../../packages/legal-rules/engine/evaluate'
import type { Claim, Pack, Rule } from '../../../packages/legal-rules/src/contract'
import type { Finding } from '@/lib/legal/review/questions'
import {
  canUseExceptionSignal,
  sizeEvidence,
  isCombinedSizeException,
  MANUAL_SIZE_EXCEPTION_LABEL,
  SIZE_EXCEPTION_CAUTION,
} from '@/lib/legal/review/sizeExceptionEvidence'
import type { ExceptionSignal } from '@/lib/legal/review/reviewCase'
import { dateHasDelegation, MAP_EXEMPTION_AUTHORITY } from '@/lib/legal/review/approvalRouting'
import { evidenceRows } from '@/lib/legal/readingAids'
import { describeCheck, STANDING_WORDS } from '@/lib/legal/review/wording'

/** Wide enough to read an exception in two or three lines, never the whole window's width. */
const EXCEPTION_MENU_CLASS = 'max-w-[min(30rem,var(--radix-select-content-available-width))]'

/**
 * An exception's label split into its wording and the citation it ends with ("… (§64(2))",
 * "… (FPPR §44(3)(e))"), so a menu can lead with the citation. A label with none keeps its text.
 */
function exceptionWording(label: string): { text: string; cited?: string } {
  // One level of brackets inside the citation: "(§64(2))", "(FPPR §44(3)(h)–(i))".
  const m = /^(.*\S)\s*\(((?:[^()]|\([^()]*\))*§(?:[^()]|\([^()]*\))*)\)\s*$/.exec(label)
  return m ? { text: m[1], cited: m[2] } : { text: label }
}

const ProvisionLink = lazy(() => import('./ProvisionPreview').then((m) => ({ default: m.ProvisionLink })))

export const STANDING_TONE: Record<ExceptionStanding, BadgeTone> = {
  proposed: 'warning',
  supported: 'info',
  relied_on: 'info',
  decided: 'info',
  unanswered: 'warning',
  pending: 'warning',
  not_supported: 'danger',
}

/** The evidence row a reviewer can always add, beside the ones the exception asks for. */
const OTHER = 'Other evidence'

/** An evidence row's label longer than this is cut to two lines in a sidebar, so it gets an (i) holding all of it. */
const LONG_EVIDENCE_LABEL = 90

/**
 * A public record's words added to a claim's evidence, in the row the signal names when the
 * exception asks for it (`asked`), else under *Other evidence*: appended to what is there, never
 * replacing it, and once only. The reviewer's click is the only way in.
 */
export function withSignalEvidence(claim: Claim, signal: ExceptionSignal, asked: readonly string[] = []): Claim {
  const label = signal.row && asked.includes(signal.row) ? signal.row : OTHER
  const current = claim.evidence?.find((e) => e.label === label)
  if (current?.reference?.includes(signal.text)) return claim
  const reference = [current?.reference, signal.text].filter(Boolean).join(' ')
  // A composite reference cannot predate its latest source or silently date an undated record.
  const date = current?.reference
    ? current.date && signal.date
      ? [current.date, signal.date].sort()[1]
      : undefined
    : signal.date
  const row = { label, reference, ...(date ? { date } : {}) }
  return {
    ...claim,
    ...(claim.reviewedFor ? { reviewedFor: undefined } : {}),
    evidence: [...(claim.evidence ?? []).filter((e) => e.label !== label), row],
  }
}

/** Whether a signal may be added now: evidence-only ones and older combined §64(2) claims wait for the reviewer's choice. */
const mayUseSignal = (rule: string, signal: ExceptionSignal, selected?: string) =>
  (signal.evidenceOnly ? selected === signal.exception : true) &&
  canUseExceptionSignal(rule, signal.exception, selected)

/**
 * On a raised finding: the exceptions the law makes to its rule, the one the reviewer relies on,
 * and their rationale, evidence and (for an exception that needs a decision) the decision. The
 * finding stays raised; the evaluator says where the claim stands.
 */
export function ExceptionClaim({
  pack,
  rule,
  finding,
  date,
  signals = [],
  onChange,
}: {
  pack: Pack
  rule: Rule
  finding: Finding
  /** The review's date: a reading aid's evidence row is asked only on the dates it holds (`readingAids.ts`). */
  date?: string
  /** Public records bearing on an exception, read on the reviewer's click (`tenureSignals.ts`). */
  signals?: ExceptionSignal[]
  onChange: (claim: Claim | undefined) => void
}) {
  const options = rule.exceptions ?? []
  if (!options.length || finding.status !== 'review_required') return null
  const chosen = 'exception' in finding ? finding.exception : undefined
  const delegatedAuthority =
    date && dateHasDelegation(date) && pack.id === 'bc.forest-permits' && chosen?.provision === '15.3'
      ? MAP_EXEMPTION_AUTHORITY
      : undefined
  const claim = chosen?.claim
  const offered = signals
    .map((s) => sizeEvidence(s, options))
    .filter((s) => s.pack === pack.id && (!s.rule || s.rule === rule.id) && options.some((x) => x.id === s.exception))
  // A legacy §64(2) record, or an evidence-only signal, is only corroboration for an explicitly selected claim.
  const relyOnSignal = (signal: ExceptionSignal) => {
    if (!mayUseSignal(rule.id, signal, claim?.exception)) return
    const base: Claim =
      claim && claim.exception === signal.exception ? claim : { rule: rule.id, exception: signal.exception }
    onChange(withSignalEvidence(base, signal, evidenceRows(pack, rule, signal.exception, date)))
  }
  // The release's own rows, then a reading aid's for the date, then the row a reviewer can always add.
  const rows = chosen ? [...evidenceRows(pack, rule, chosen.id, date), OTHER] : []
  const evidenceOf = (label: string) => claim?.evidence?.find((e) => e.label === label)
  const update = (patch: Partial<Claim>) => claim && onChange({ ...claim, reviewedFor: undefined, ...patch })
  const check = chosen && claim && date && chosen.kind === 'by-law' ? claimEvidence(chosen, claim, date) : null
  const setEvidence = (label: string, patch: { reference?: string; date?: string }) => {
    const row = { label, ...evidenceOf(label), ...patch }
    if (!row.reference?.trim()) delete row.reference
    if (!row.date) delete row.date
    const others = (claim?.evidence ?? []).filter((e) => e.label !== label)
    const evidence = row.reference || row.date ? [...others, row] : others
    update({ evidence: evidence.length ? evidence : undefined })
  }
  const choose = (id: string) => {
    if (!id) return onChange(undefined)
    // An approval, rationale and references belong only to the pathway reviewed.
    // In particular, an FSP approval cannot establish an FOP exemption.
    if (claim?.exception !== id) onChange({ rule: rule.id, exception: id })
  }
  // Inputs keep their own text until they lose focus, so each claim's fields start from it.
  const keyed = (part: string) => `${rule.id}:${claim?.exception ?? ''}:${part}`
  return (
    <div className="space-y-2" data-exception-claim={rule.id}>
      <FormField
        label="Propose an exception"
        description="Choose a route to investigate. Recording a claim never clears the finding."
        group
      >
        <StyledSelect
          aria-label={`Exception proposed for ${rule.title}`}
          value={claim?.exception ?? ''}
          options={[
            { value: '', label: 'None' },
            ...options.map((x) => {
              const { text, cited } = exceptionWording(x.label)
              return {
                value: x.id,
                searchText: x.label,
                // In the menu: the provision first, then the wording, wrapped in a menu of reading width.
                label: (
                  <span className="block whitespace-normal py-0.5">
                    <span className="font-mono font-semibold">{cited ?? x.provision}</span> {text}
                  </span>
                ),
                // On the trigger: one line, cut short; the whole wording is in the menu and the claim below.
                selectedLabel: `${cited ?? x.provision} · ${text}`,
              }
            }),
          ]}
          contentClassName={EXCEPTION_MENU_CLASS}
          onValueChange={choose}
        />
      </FormField>
      {offered.length > 0 && (
        <div className="space-y-1 rounded border border-border p-2" data-testid="exception-signals">
          <p className="font-medium">Public records that bear on an exception</p>
          <p className="text-muted-foreground">Records can support further checks. Only you can propose a route.</p>
          <ul className="space-y-1">
            {offered.map((s) => (
              <li key={`${s.exception}|${s.record}|${s.text}`} className="space-y-0.5">
                <span className="block">
                  <span className="font-medium">{options.find((x) => x.id === s.exception)!.label}:</span> {s.text}
                </span>
                {mayUseSignal(rule.id, s, claim?.exception) ? (
                  <TextButton onClick={() => relyOnSignal(s)}>
                    {claim?.exception === s.exception ? 'Add to the evidence' : 'Propose this route with the record'}
                  </TextButton>
                ) : (
                  <span className="text-muted-foreground">
                    Evidence only. Select a claim yourself before adding this record.
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {chosen && claim && (
        <div className="space-y-2 rounded border border-border bg-card p-2">
          <p className="flex flex-wrap items-center gap-2">
            <Badge
              tone={isCombinedSizeException(rule.id, chosen.id) ? 'warning' : STANDING_TONE[chosen.standing]}
              size="sm"
            >
              {isCombinedSizeException(rule.id, chosen.id) && chosen.standing === 'proposed'
                ? MANUAL_SIZE_EXCEPTION_LABEL
                : STANDING_WORDS[chosen.standing]}
            </Badge>
            <span className="text-muted-foreground">
              {chosen.kind === 'decision'
                ? chosen.standing === 'decided'
                  ? `Decided by ${claim.decision?.by} on ${claim.decision?.date}.`
                  : `Needs a decision: ${delegatedAuthority ?? chosen.decidedBy ?? 'by the person the law names'}.`
                : isCombinedSizeException(rule.id, chosen.id)
                  ? SIZE_EXCEPTION_CAUTION
                  : 'Confirm the conditions against the cited provision.'}
            </span>
          </p>
          <p>
            <Suspense fallback={<span>{chosen.provision}</span>}>
              <ProvisionLink
                citation={{
                  sourceUrl: chosen.source.url,
                  sourceTitle: chosen.source.title,
                  provision: chosen.provision,
                  rule: { pack: pack.id, id: exceptionKey(rule.id, chosen.id), version: pack.version },
                }}
              />
            </Suspense>
          </p>
          {chosen.condition && (
            <ul className="space-y-0.5 rounded bg-muted p-1.5">
              {chosen.condition.trace.flat().map((check, i) => {
                const line = describeCheck(pack, check)
                return (
                  <li key={i} className="flex justify-between gap-2">
                    <span>
                      {line.asks}
                      <span className="text-muted-foreground"> · answer {line.answer}</span>
                    </span>
                    <span className="shrink-0">{line.held}</span>
                  </li>
                )
              })}
            </ul>
          )}
          <FormField label="Rationale">
            <textarea
              key={keyed('rationale')}
              className={FORM_INPUT_CLASS + ' min-h-16'}
              defaultValue={claim.rationale ?? ''}
              placeholder="Why the exception applies to this block"
              onBlur={(e) => {
                const rationale = e.target.value.trim()
                if (rationale !== (claim.rationale ?? '')) update({ rationale: rationale || undefined })
              }}
            />
          </FormField>
          <div className="space-y-1">
            <p className="flex items-baseline justify-between gap-2">
              <span className="font-medium">Evidence</span>
              <span className="w-[8.5rem] shrink-0 text-muted-foreground">Dated</span>
            </p>
            {rows.map((label) => (
              // What the row is evidence of, held to two lines with the rest behind its (i): an order's row runs to a
              // paragraph, and beside its date field that paragraph stood seven lines tall in a sidebar.
              <div key={label} className="space-y-1" role="group" aria-label={label} data-evidence-row="">
                <p className="flex items-start gap-1 text-muted-foreground">
                  <span className="line-clamp-2 min-w-0" title={label}>
                    {label}
                  </span>
                  {label.length > LONG_EVIDENCE_LABEL && (
                    <InfoTip label="The whole evidence row" bubbleClassName="w-80">
                      {label}
                    </InfoTip>
                  )}
                </p>
                <div className="grid grid-cols-[1fr_8.5rem] gap-1.5">
                  <input
                    key={keyed('ref:' + label)}
                    aria-label={label}
                    className={FORM_INPUT_CLASS}
                    defaultValue={evidenceOf(label)?.reference ?? ''}
                    placeholder="Document, file or reference"
                    onBlur={(e) => {
                      if (e.target.value.trim() !== (evidenceOf(label)?.reference ?? ''))
                        setEvidence(label, { reference: e.target.value.trim() })
                    }}
                  />
                  <input
                    type="date"
                    aria-label={`${label} date`}
                    className={FORM_INPUT_CLASS}
                    value={evidenceOf(label)?.date ?? ''}
                    onChange={(e) => setEvidence(label, { date: e.target.value })}
                  />
                </div>
              </div>
            ))}
          </div>
          {check && (
            <div className="space-y-1 rounded border border-border p-2">
              <p className="font-medium">Evidence review · {date}</p>
              <p className="text-muted-foreground">
                {check.missing.length
                  ? `${check.missing.length} evidence ${check.missing.length === 1 ? 'row needs' : 'rows need'} a reference dated by this day.`
                  : 'Dated references recorded.'}{' '}
                {!claim.rationale?.trim() && 'Add the rationale.'}{' '}
                {chosen.condition?.result === false
                  ? 'The answers contradict this route.'
                  : chosen.condition?.result === null
                    ? 'Answer the outstanding conditions.'
                    : ''}
              </p>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={chosen.standing === 'relied_on'}
                  disabled={!check.ready || chosen.condition?.result === false || chosen.condition?.result === null}
                  onChange={(e) => update({ reviewedFor: e.target.checked ? date : undefined })}
                />
                <span>I checked the conditions and confirmed the cited evidence was available by this date.</span>
              </label>
            </div>
          )}
          {chosen.kind === 'decision' && (
            <div className="space-y-1">
              <p className="font-medium">Decision</p>
              <div className="grid grid-cols-[1fr_8.5rem] gap-1.5">
                <FormField label="Decided by">
                  <input
                    key={keyed('by')}
                    className={FORM_INPUT_CLASS}
                    defaultValue={claim.decision?.by ?? ''}
                    placeholder={delegatedAuthority ?? chosen.decidedBy}
                    onBlur={(e) => {
                      const by = e.target.value.trim()
                      if (by !== (claim.decision?.by ?? ''))
                        update({ decision: by || claim.decision?.date ? { ...claim.decision, by } : undefined })
                    }}
                  />
                </FormField>
                <FormField label="On">
                  <input
                    type="date"
                    aria-label="Decision date"
                    className={FORM_INPUT_CLASS}
                    value={claim.decision?.date ?? ''}
                    onChange={(e) =>
                      update({
                        decision: {
                          ...claim.decision,
                          by: claim.decision?.by ?? '',
                          date: e.target.value || undefined,
                        },
                      })
                    }
                  />
                </FormField>
              </div>
              <FormField label="Reference">
                <input
                  key={keyed('reference')}
                  className={FORM_INPUT_CLASS}
                  defaultValue={claim.decision?.reference ?? ''}
                  placeholder="The decision's file or letter"
                  onBlur={(e) => {
                    const reference = e.target.value.trim()
                    if (reference !== (claim.decision?.reference ?? ''))
                      update({
                        decision: {
                          ...claim.decision,
                          by: claim.decision?.by ?? '',
                          reference: reference || undefined,
                        },
                      })
                  }}
                />
              </FormField>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
