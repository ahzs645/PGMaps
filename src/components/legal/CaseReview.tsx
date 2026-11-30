import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { DisclosureRow } from '@/components/ui/disclosure'
import { FORM_INPUT_CLASS, FormField, NullableNumberField, StyledSelect } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { ToolDisclosure } from '@/components/ui/tool-section'
import { ACTION_KIND } from '@/lib/legal/decisionTree'
import { cn } from '@/lib/utils'
import { assess } from '../../../packages/legal-rules/engine/evaluate'
import type { Measurement } from '../../../packages/legal-rules/engine/spatialFacts'
import { boundHere, caseInputs } from '@/lib/legal/review/measurements'
import {
  releaseKey,
  type Claim,
  type Fact,
  type FactSet,
  type Pack,
  type Scalar,
} from '../../../packages/legal-rules/src/contract'
import { releaseWindow } from '../../../packages/legal-rules/src/releaseWindow'
import type { ReviewCase } from '@/lib/legal/review/reviewCase'
import { chooseRelease, DEFAULT_ENTERED_IN, instrumentOf, setClaim } from '@/lib/legal/review/caseEdits'
import { ExceptionClaim, STANDING_TONE } from './ExceptionClaim'
import { recordLinkedAnswer, setLinkedFact, sharedQuestion, type SharedQuestion } from '@/lib/legal/review/linkedFacts'
import { changeReviewDate, PROFILE_RELEASES } from '@/lib/legal/review/releaseHistory'
import {
  dateGaps,
  dateGapText,
  findingCounts,
  questions,
  type Finding,
  type Question,
} from '@/lib/legal/review/questions'
import type { ExceptionSignal } from '@/lib/legal/review/reviewCase'
import { isActive, kindGroups, REVIEW_GROUP_LABEL, type BesideItem } from '@/lib/legal/review/kindGroups'
import { topicSections } from '@/lib/legal/review/topics'
import { isCombinedSizeException, MANUAL_SIZE_EXCEPTION_LABEL } from '@/lib/legal/review/sizeExceptionEvidence'
import { describeCheck, formatValue, STANDING_WORDS, STATUS_WORDS, type Status } from '@/lib/legal/review/wording'

const RuleFlow = lazy(() => import('./RuleFlow'))
const ProvisionLink = lazy(() => import('./ProvisionPreview').then((m) => ({ default: m.ProvisionLink })))
const DecisionFlowchart = lazy(() => import('./DecisionFlowchart').then((m) => ({ default: m.DecisionFlowchart })))

const STATUS_TONE: Record<Status, BadgeTone> = {
  review_required: 'warning',
  missing_evidence: 'info',
  condition_not_triggered: 'neutral',
  outside_scope: 'neutral',
  outside_source_window: 'warning',
}

function Answer({
  question,
  value,
  hint,
  onChange,
}: {
  question: Question
  value: Scalar | null
  hint?: ReactNode
  onChange: (value: Scalar | undefined) => void
}) {
  const { fact } = question
  const label = fact.label + (fact.unit && fact.type === 'number' ? ` (${fact.unit})` : '')
  if (fact.type === 'boolean' || fact.type === 'choice') {
    const options = answerOptions(fact)
    return (
      <FormField label={label} description={hint} group>
        <StyledSelect
          aria-label={label}
          value={value === null ? '' : String(value)}
          options={options}
          onValueChange={(v) => onChange(v === '' ? undefined : fact.type === 'boolean' ? v === 'true' : v)}
        />
      </FormField>
    )
  }
  if (fact.type === 'number')
    return (
      <NullableNumberField
        label={label}
        description={hint}
        value={typeof value === 'number' ? value : null}
        min={fact.min}
        max={fact.max}
        updateOn="commit"
        onValueChange={(v) => onChange(v ?? undefined)}
      />
    )
  return (
    <FormField label={label} description={hint}>
      <input
        className={FORM_INPUT_CLASS}
        defaultValue={value === null ? '' : String(value)}
        onBlur={(e) => onChange(e.target.value.trim() || undefined)}
      />
    </FormField>
  )
}

/** Choices for a question, as the dropdown lists them. */
const answerOptions = (fact: Fact) => [
  { value: '', label: 'Not answered' },
  ...(fact.type === 'boolean'
    ? [
        { value: 'true', label: 'Yes' },
        { value: 'false', label: 'No' },
      ]
    : (fact.choices ?? []).map((c) => ({ value: c, label: c }))),
]
const fromOption = (fact: Fact, v: string): Scalar | undefined =>
  v === '' ? undefined : fact.type === 'boolean' ? v === 'true' : v

/**
 * A question another instrument asks about the same fact, shown in place of asking it again: the
 * release it is answered under, the copy recorded here, or both answers when they differ.
 */
function LinkedQuestion({
  question,
  shared,
  hint,
  onChange,
  onRecord,
}: {
  question: Question
  shared: Exclude<SharedQuestion, { kind: 'ask' }>
  hint?: ReactNode
  onChange: (value: Scalar | undefined, resolve?: boolean) => void
  onRecord: () => void
}) {
  const { fact } = question
  const [changing, setChanging] = useState(false)
  if (shared.kind === 'conflict')
    return (
      <div className="space-y-1 rounded border border-warning/40 p-1.5 text-xs" data-testid="linked-question">
        <p className="font-medium">{fact.label}</p>
        <p>The instruments that ask this hold different answers:</p>
        <ul className="list-disc pl-4">
          {shared.answers.map((a) => (
            <li key={releaseKey(a.pack)}>
              {a.pack.title} {a.pack.version}: {formatValue(fact, a.value)}
            </li>
          ))}
        </ul>
        <FormField label="One answer for both" group>
          <StyledSelect
            aria-label={`One answer for both: ${fact.label}`}
            value=""
            options={answerOptions(fact)}
            onValueChange={(v) => onChange(fromOption(fact, v), true)}
          />
        </FormField>
      </div>
    )
  if (changing && shared.kind !== 'differs')
    return (
      <Answer
        question={question}
        value={shared.value}
        hint={
          <>
            {hint}
            {hint ? ' ' : ''}Changing it here changes the answer under {shared.under.title} too.
          </>
        }
        onChange={(v) => {
          setChanging(false)
          onChange(v)
        }}
      />
    )
  const under = shared.under.title
  return (
    <div className="text-xs" data-testid="linked-question" data-fact={fact.id}>
      <p className="font-medium">{fact.label}</p>
      <p className="text-muted-foreground">
        {shared.kind === 'differs' ? (
          <>Answered differently under {under}; choose one answer there.</>
        ) : shared.kind === 'unrecorded' ? (
          <>
            Answered under {under}: {formatValue(fact, shared.value)}. Not yet recorded for this release.{' '}
            <TextButton onClick={onRecord}>Record it here too</TextButton>
          </>
        ) : shared.value === null ? (
          <>
            Asked under {under}. <TextButton onClick={() => setChanging(true)}>Answer here</TextButton>
          </>
        ) : (
          <>
            Answered under {under}: {formatValue(fact, shared.value)}.{' '}
            <TextButton onClick={() => setChanging(true)}>Change</TextButton>
          </>
        )}
      </p>
    </div>
  )
}

function FindingRow({
  pack,
  finding,
  facts,
  date,
  signals,
  onClaim,
}: {
  pack: Pack
  finding: Finding
  facts: FactSet
  date: string
  signals?: ExceptionSignal[]
  onClaim: (claim: Claim | undefined) => void
}) {
  const exception = 'exception' in finding ? finding.exception : undefined
  const rule = pack.rules.find((r) => r.id === finding.rule)!
  const stages = (
    [
      ['Applies when', 'scope' in finding ? finding.scope : undefined],
      ['Triggers when', 'condition' in finding ? finding.condition : undefined],
    ] as const
  ).filter(([, stage]) => stage && stage.trace.length)
  return (
    <DisclosureRow
      title={finding.title}
      summary={
        // One badge fits the row: a claimed exception's standing says the rule was raised as well.
        exception ? (
          <Badge
            tone={isCombinedSizeException(rule.id, exception.id) ? 'warning' : STANDING_TONE[exception.standing]}
            size="sm"
          >
            {isCombinedSizeException(rule.id, exception.id)
              ? MANUAL_SIZE_EXCEPTION_LABEL
              : STANDING_WORDS[exception.standing]}
          </Badge>
        ) : (
          <Badge tone={STATUS_TONE[finding.status]} size="sm">
            {STATUS_WORDS[finding.status]}
          </Badge>
        )
      }
      contentClassName="space-y-2 text-xs"
    >
      <p>
        <Suspense
          fallback={
            <a className="underline" href={finding.source.url} target="_blank" rel="noreferrer">
              {finding.source.title}, {finding.provision}
            </a>
          }
        >
          <ProvisionLink
            citation={{
              sourceUrl: finding.source.url,
              sourceTitle: finding.source.title,
              provision: finding.provision,
              rule: { pack: pack.id, id: rule.id, version: pack.version },
            }}
          />
        </Suspense>
      </p>
      {'finding' in finding && <p className="font-medium">{finding.finding}</p>}
      {'actions' in finding &&
        finding.actions.map((a, i) => (
          <p key={i}>
            <span className="font-medium">{ACTION_KIND[a.kind]}:</span> {a.description}
          </p>
        ))}
      {/* Policy or a letter read beside the finding: never its legal basis, and it binds nobody on its own. */}
      {rule.context?.map((c, i) => {
        const source = pack.sources.find((s) => s.id === c.source)!
        return (
          <p key={`context-${i}`} className="text-muted-foreground">
            <span className="font-medium">Beside it, not law:</span> {c.note}{' '}
            <Suspense fallback={<span>{c.provision}</span>}>
              <ProvisionLink citation={{ sourceUrl: source.url, sourceTitle: source.title, provision: c.provision }} />
            </Suspense>
          </p>
        )
      })}
      <ExceptionClaim pack={pack} rule={rule} finding={finding} signals={signals} onChange={onClaim} />
      {stages.map(([heading, stage]) => (
        <div key={heading} className="space-y-1">
          <p className="font-medium">{heading}</p>
          {stage!.trace.map((group, g) => (
            <ul key={g} className="space-y-0.5 rounded bg-muted p-1.5">
              {stage!.trace.length > 1 && <li className="text-muted-foreground">Either, case {g + 1}:</li>}
              {group.map((check, c) => {
                const line = describeCheck(pack, check)
                return (
                  <li key={c} className="flex justify-between gap-2">
                    <span>
                      {line.asks}
                      <span className="text-muted-foreground"> · answer {line.answer}</span>
                    </span>
                    <span
                      className={cn(
                        'shrink-0',
                        line.result === false && 'text-muted-foreground',
                        line.result === null && 'italic',
                      )}
                    >
                      {line.held}
                    </span>
                  </li>
                )
              })}
            </ul>
          ))}
        </div>
      ))}
      <Suspense fallback={null}>
        <RuleFlow pack={pack} rule={rule} finding={finding} facts={facts} date={date} />
      </Suspense>
    </DisclosureRow>
  )
}

/**
 * Policy and letters beside the findings they inform: each names the finding, its status and the
 * heading it sits under, so a reviewer sees which findings come from law and which text is guidance.
 * Beside a finding that is settled, it is folded away.
 */
function BesideFindings({ items }: { items: BesideItem[] }) {
  const row = (b: BesideItem, i: number) => (
    <li key={`${b.pack.id}:${b.finding.rule}:${i}`} className="space-y-0.5 rounded bg-muted p-1.5">
      <p>
        <span className="font-medium">Beside “{b.finding.title}”</span>{' '}
        <Badge tone={STATUS_TONE[b.finding.status]} size="sm">
          {STATUS_WORDS[b.finding.status]}
        </Badge>{' '}
        <span className="text-muted-foreground">
          {b.pack.title}, under {REVIEW_GROUP_LABEL[b.findingGroup]}
        </span>
      </p>
      <p>
        {b.context.note}{' '}
        <Suspense fallback={<span>{b.context.provision}</span>}>
          <ProvisionLink
            citation={{ sourceUrl: b.source.url, sourceTitle: b.source.title, provision: b.context.provision }}
          />
        </Suspense>
      </p>
    </li>
  )
  const active = items.filter((b) => isActive(b.finding))
  const settled = items.filter((b) => !isActive(b.finding))
  return (
    <div className="space-y-1 text-xs" data-testid="review-beside-findings">
      {active.length > 0 ? (
        <ul className="space-y-1">{active.map(row)}</ul>
      ) : (
        <p className="text-muted-foreground">No finding they inform needs review or an answer.</p>
      )}
      {settled.length > 0 && (
        <DisclosureRow title={`Beside settled rules (${settled.length})`} summary="Not triggered, or not applying">
          <ul className="space-y-1">{settled.map(row)}</ul>
        </DisclosureRow>
      )}
    </div>
  )
}

export interface CaseReviewProps {
  /** Every release this browser has: built in and installed on the legal rules page. */
  library: Pack[]
  /** The instruments this case may use (`bc.fppr`, `bc.pgtsa.biodiversity`). */
  instruments: string[]
  review: ReviewCase
  onChange: (next: ReviewCase) => void
  /** Facts this tool's calculations fill (`measures`); they are shown, never asked. */
  measurements: Measurement[]
  /** A line under a question, by fact id. */
  hints?: Partial<Record<string, ReactNode>>
  /** What the questions shared by several provisions are grouped under: "Whole block", "Whole landscape". */
  caseLabel?: string
  /** Public records bearing on an exception, offered beside it (`tenureSignals.ts`); never an answer. */
  signals?: ExceptionSignal[]
  /** Where answers are entered, for their evidence: "the block planner", "the road designer". */
  enteredIn?: string
  /**
   * The calculations this tool runs (operation ids, `packages/legal-rules/spatial/`): a fact a release
   * binds to one of them is shown as measured, never asked. A fact bound to another tool's calculation is
   * asked here. Absent, every bound fact is measured.
   */
  measures?: readonly string[]
  testId?: string
}

/**
 * One review case: the releases used, the questions still open, and every rule's finding in
 * words with its flowchart. Only questions a rule is waiting on are asked; the rest appear as the
 * answers unlock them (`questions.ts`).
 */
export function CaseReview({
  library,
  instruments,
  review,
  onChange,
  measurements,
  hints = {},
  caseLabel,
  signals,
  enteredIn = DEFAULT_ENTERED_IN,
  measures,
  testId,
}: CaseReviewProps) {
  const packs = library.filter((p) => instruments.includes(p.id) && review.selected.includes(releaseKey(p)))
  const inputs = caseInputs(packs, review, measurements, { measures, enteredIn })
  let report: ReturnType<typeof assess> | undefined
  let problem = ''
  try {
    report = assess(review.date, packs, inputs)
  } catch (e) {
    problem = e instanceof Error ? e.message : 'The review could not be evaluated.'
  }
  // A release that does not cover the date assessed none of its rules: said plainly, never as "does not apply".
  const gaps = report ? dateGaps(review.date, report.releases) : []
  // Every release's questions first, so a question two instruments ask is asked under one of them.
  const askedBy = new Map(
    (report?.releases ?? []).map((release) => {
      const measured = new Set(boundHere(release.pack, measures).map((b) => b.fact))
      return [releaseKey(release.pack), questions(release.pack, release.facts, release.findings, measured)] as const
    }),
  )
  // Under four headings by the kind of instrument each rule rests on (`kindGroups.ts`).
  const releaseOf = new Map((report?.releases ?? []).map((r) => [r.pack, r]))
  const groups = kindGroups(
    (report?.releases ?? []).map((r) => ({
      pack: r.pack,
      questions: askedBy.get(releaseKey(r.pack))!,
      findings: r.findings,
    })),
    caseLabel,
  )
  // The flowchart lists every provision of the release, whatever heading it is under.
  const chartTopicsOf = new Map(
    (report?.releases ?? []).map((r) => [
      r.pack,
      topicSections(r.pack, askedBy.get(releaseKey(r.pack))!, r.findings, caseLabel)
        .filter((x) => x.findings.length)
        .map((x) => ({ id: x.topic.id, label: x.topic.label, rules: x.findings.map((f) => f.rule) })),
    ]),
  )
  const listed = (pack: Pack, id: string) =>
    !!askedBy.get(releaseKey(pack))?.some((q) => q.fact.id === id && q.state !== 'measured')
  const linked = (pack: Pack, q: Question) =>
    q.state === 'measured' ? null : sharedQuestion(review, packs, pack, q.fact.id, listed)
  // A question asked under another release is not waiting here.
  const waiting = (pack: Pack, q: Question) => {
    const kind = q.state === 'open' ? linked(pack, q)?.kind : undefined
    return q.state === 'open' && kind !== 'elsewhere' && kind !== 'differs'
  }
  const answer = (pack: Pack, q: Question, value: Scalar | null) => {
    const shared = linked(pack, q)
    const change = (v: Scalar | undefined, resolve?: boolean) =>
      onChange(setLinkedFact(review, packs, pack, q.fact.id, v, { resolve, enteredIn }))
    if (shared && shared.kind !== 'ask')
      return (
        <LinkedQuestion
          key={q.fact.id}
          question={q}
          shared={shared}
          hint={hints[q.fact.id]}
          onChange={change}
          onRecord={() =>
            'under' in shared && onChange(recordLinkedAnswer(review, packs, pack, q.fact.id, shared.under, enteredIn))
          }
        />
      )
    const also = shared?.also.map((p) => p.title).join(' and ')
    return (
      <Answer
        key={q.fact.id}
        question={q}
        value={value}
        hint={
          also ? (
            <>
              {hints[q.fact.id]}
              {hints[q.fact.id] ? ' ' : ''}Also answers {also}, which asks the same.
            </>
          ) : (
            hints[q.fact.id]
          )
        }
        onChange={(v) => change(v)}
      />
    )
  }
  return (
    <div className="space-y-3" data-testid={testId}>
      <div className="grid grid-cols-2 gap-2">
        {instruments.map((instrument) => {
          const releases = library.filter((p) => p.id === instrument)
          const chosen = review.selected.find((k) => instrumentOf(k) === instrument) ?? ''
          return (
            <FormField key={instrument} label={releases[0]?.title ?? instrument} group>
              <StyledSelect
                aria-label={`Release of ${releases[0]?.title ?? instrument}`}
                value={chosen}
                options={[
                  { value: '', label: 'Not used' },
                  ...releases.map((p) => {
                    const window = releaseWindow(p)
                    return {
                      value: releaseKey(p),
                      label: `Release ${p.version} · ${window.from === window.through ? window.from : `${window.from} to ${window.through}`}`,
                    }
                  }),
                ]}
                onValueChange={(key) =>
                  onChange(chooseRelease(review, instrument, releases.find((p) => releaseKey(p) === key) ?? null))
                }
              />
            </FormField>
          )
        })}
        <FormField label="Legal assessment date" description="Separate from the year on the map.">
          <input
            type="date"
            className={FORM_INPUT_CLASS}
            value={review.date}
            onChange={(e) =>
              e.target.value && onChange(changeReviewDate(review, e.target.value, PROFILE_RELEASES, library))
            }
          />
        </FormField>
      </div>
      <p className="text-2xs text-muted-foreground">
        Other releases are installed on the{' '}
        <a className="underline" href="/dev/legal-rules">
          legal rules page
        </a>
        .
      </p>
      {problem && <InlineAlert tone="error">{problem}</InlineAlert>}
      {gaps.length > 0 && (
        <InlineAlert tone="warning" title="Not assessed on this date">
          <span data-testid="review-date-gaps">
            {gaps.length === 1 ? 'One release does not' : `${gaps.length} releases do not`} cover the legal assessment
            date {review.date}:{' '}
            {gaps
              .map(
                (g) =>
                  `${g.pack.title} ${g.pack.version} (${releaseWindow(g.pack).from} to ${releaseWindow(g.pack).through})`,
              )
              .join('; ')}
            . Their rules were not assessed, which is not the same as not applying.
          </span>
        </InlineAlert>
      )}
      {groups.map((group) => (
        <section
          key={group.group}
          className="space-y-2 border-t pt-2"
          aria-label={group.label}
          data-testid="review-kind"
          data-kind={group.group}
        >
          <h4 className="text-xs font-semibold tracking-wide uppercase text-muted-foreground">{group.label}</h4>
          {group.group === 'policy' && (
            <p className="text-xs text-muted-foreground">
              Policy and letters bind nobody on their own and raise no finding. Each is shown beside the finding it
              informs, which rests on the law named there.
            </p>
          )}
          {group.releases.map(({ pack, first, alsoUnder, sections }) => {
            const release = releaseOf.get(pack)!
            const asked = askedBy.get(releaseKey(pack))!
            const counts = findingCounts(release.findings)
            const gap = gaps.find((g) => g.pack === pack)
            const facts = release.facts
            const value = (fact: Fact) => facts.facts.find((f) => f.id === fact.id)?.value ?? null
            const answers = Object.fromEntries(facts.facts.map((f) => [f.id, f.value]))
            const chartTopics = chartTopicsOf.get(pack)!
            const elsewhere = alsoUnder.map((g) => REVIEW_GROUP_LABEL[g]).join(' and ')
            const Wrap = first ? 'section' : 'div'
            return (
              <Wrap
                key={`${group.group}:${releaseKey(pack)}`}
                className="space-y-1"
                // The release is a named region once, under its first heading; a later heading continues it.
                aria-label={first ? pack.title : undefined}
                data-release={releaseKey(pack)}
              >
                <p className="text-xs font-medium">
                  {pack.title} {pack.version}
                  {first ? (
                    <span className="font-normal text-muted-foreground">
                      {' '}
                      · {counts.review} need review
                      {counts.exception ? ` (${counts.exception} relying on an exception)` : ''} · {counts.open} need an
                      answer · {counts.clear} not triggered · {counts.notApplicable} do not apply
                      {counts.outsideDates ? ` · ${counts.outsideDates} not assessed on this date` : ''}
                      {elsewhere ? ` · rules also under ${elsewhere}` : ''}
                    </span>
                  ) : (
                    <span className="font-normal text-muted-foreground">
                      {' '}
                      · its rules resting on {group.label.toLowerCase()}; its summary is under{' '}
                      {REVIEW_GROUP_LABEL[alsoUnder[0]]}
                    </span>
                  )}
                </p>
                {first && gap && (
                  <InlineAlert tone="warning">
                    <span data-testid="release-date-gap">{dateGapText(gap)}</span>
                  </InlineAlert>
                )}
                {first && !asked.some((q) => waiting(pack, q)) && (
                  <p className="text-xs text-muted-foreground">No rule is waiting on an answer.</p>
                )}
                {sections.map(({ topic, questions: asks, findings }) => {
                  const open = asks.filter((q) => waiting(pack, q))
                  const rest = asks.filter((q) => !open.includes(q))
                  const active = findings.filter(
                    (f) => f.status === 'review_required' || f.status === 'missing_evidence',
                  )
                  const reviewing = findings.filter((f) => f.status === 'review_required').length
                  // Not assessed on this date: listed in the open, never folded among the settled rules.
                  const unassessed = findings.filter((f) => f.status === 'outside_source_window')
                  const settled = findings.filter((f) => !active.includes(f) && f.status !== 'outside_source_window')
                  // A question asked under another instrument, and not yet answered there, is not answered here.
                  const askedElsewhere = rest.filter((q) => {
                    const shared = q.state === 'open' ? linked(pack, q) : null
                    return shared?.kind === 'elsewhere' && shared.value === null
                  }).length
                  const summary =
                    [
                      open.length ? `${open.length} to answer` : '',
                      reviewing ? `${reviewing} need${reviewing === 1 ? 's' : ''} review` : '',
                      unassessed.length ? `${unassessed.length} not assessed on this date` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ') ||
                    (findings.length
                      ? 'Settled'
                      : [
                          rest.length > askedElsewhere ? `${rest.length - askedElsewhere} answered` : '',
                          askedElsewhere ? `${askedElsewhere} asked under another instrument` : '',
                        ]
                          .filter(Boolean)
                          .join(' · '))
                  return (
                    <ToolDisclosure
                      // A provision that comes to need an answer or a review opens again, so a question
                      // the last answer unlocked is never hidden in a folded section.
                      key={`${topic.id}:${open.length > 0 || reviewing > 0}`}
                      label={topic.label}
                      summary={summary}
                      defaultOpen={open.length > 0 || reviewing > 0}
                      toggleProps={{ 'data-topic': topic.id }}
                      contentClassName="space-y-2"
                    >
                      {findings.length > 0 && (
                        <div className="flex justify-end">
                          <Suspense fallback={null}>
                            <DecisionFlowchart
                              pack={pack}
                              answers={answers}
                              topics={chartTopics}
                              initialTopic={topic.id}
                              triggerLabel="Decision flowchart"
                            />
                          </Suspense>
                        </div>
                      )}
                      {open.map((q) => answer(pack, q, value(q.fact)))}
                      {rest.length > 0 && open.length > 0 && (
                        <p className="text-2xs font-medium text-muted-foreground">Answered</p>
                      )}
                      {rest.map((q) =>
                        q.state === 'measured' ? (
                          <p key={q.fact.id} className="text-xs">
                            <span className="font-medium">{q.fact.label}:</span> {formatValue(q.fact, value(q.fact))}
                            <span className="block text-muted-foreground">
                              Measured in {enteredIn} · {facts.facts.find((f) => f.id === q.fact.id)?.evidence}
                            </span>
                          </p>
                        ) : (
                          answer(pack, q, value(q.fact))
                        ),
                      )}
                      {active.map((f) => (
                        <FindingRow
                          key={f.rule}
                          pack={pack}
                          finding={f}
                          facts={facts}
                          date={review.date}
                          signals={signals}
                          onClaim={(claim) => onChange(setClaim(review, pack, f.rule, claim))}
                        />
                      ))}
                      {unassessed.map((f) => (
                        <FindingRow
                          key={f.rule}
                          pack={pack}
                          finding={f}
                          facts={facts}
                          date={review.date}
                          onClaim={(claim) => onChange(setClaim(review, pack, f.rule, claim))}
                        />
                      ))}
                      {settled.length > 0 && (
                        <DisclosureRow
                          title={`Settled rules (${settled.length})`}
                          summary="Not triggered, or not applying"
                        >
                          {settled.map((f) => (
                            <FindingRow
                              key={f.rule}
                              pack={pack}
                              finding={f}
                              facts={facts}
                              date={review.date}
                              onClaim={(claim) => onChange(setClaim(review, pack, f.rule, claim))}
                            />
                          ))}
                        </DisclosureRow>
                      )}
                    </ToolDisclosure>
                  )
                })}
              </Wrap>
            )
          })}
          {group.beside.length > 0 && <BesideFindings items={group.beside} />}
        </section>
      ))}
    </div>
  )
}

/** Loads the releases this browser has, built in first; the built-in list until storage answers. */
export function useLibrary(fallback: Pack[]) {
  const [library, setLibrary] = useState(fallback)
  useEffect(() => {
    let live = true
    import('@/lib/legal/library')
      .then(({ loadLibrary }) => loadLibrary())
      .then((all) => live && setLibrary(all))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  return library
}
