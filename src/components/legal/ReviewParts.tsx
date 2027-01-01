import { appliesNotice } from '@/lib/legal/review/ruleRoles'
import { briefQuestion, plainQuestion } from '@/lib/legal/review/questionWording'
import { lazy, Suspense, useState, type ReactNode } from 'react'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { CitationSourceLink } from '@ahzs645/legalkit/citation-react'
import { DisclosureRow } from '@/components/ui/disclosure'
import { FORM_INPUT_CLASS, FormField, NullableNumberField, StyledSelect } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { contextBeside } from '@/lib/legal/readingAids'
import { cn } from '@/lib/utils'
import {
  releaseKey,
  type Claim,
  type Fact,
  type FactSet,
  type Pack,
  type Scalar,
} from '../../../packages/legal-rules/src/contract'
import { ExceptionClaim, STANDING_TONE } from './ExceptionClaim'
import type { SharedQuestion } from '@/lib/legal/review/linkedFacts'
import type { Finding, Question } from '@/lib/legal/review/questions'
import type { ExceptionSignal } from '@/lib/legal/review/reviewCase'
import { legalKitFinding } from '@/lib/legal/review/legalKitFinding'
import { isActive, REVIEW_GROUP_LABEL, type BesideItem } from '@/lib/legal/review/kindGroups'
import { isCombinedSizeException, MANUAL_SIZE_EXCEPTION_LABEL } from '@/lib/legal/review/sizeExceptionEvidence'
import { becauseText, type FollowOn } from '@/lib/legal/review/followOns'
import {
  ACTION_KIND,
  describeCheck,
  formatValue,
  STANDING_WORDS,
  STATUS_WORDS,
  type Status,
} from '@/lib/legal/review/wording'
import { splitQuestion } from '@/lib/legal/review/worklist'

const RuleFlow = lazy(() => import('./RuleFlow'))
export const ProvisionLink = lazy(() => import('./ProvisionPreview').then((m) => ({ default: m.ProvisionLink })))

export const STATUS_TONE: Record<Status, BadgeTone> = {
  review_required: 'warning',
  missing_evidence: 'info',
  condition_not_triggered: 'neutral',
  outside_scope: 'neutral',
  outside_source_window: 'warning',
}

/**
 * A question's label and what stands behind its (i). In the worklist the label is the question alone, in the text
 * colour; the release's own wording of a fact asked in plain words (it is what the rule reads), or whatever the
 * pack's wording adds after the question mark, is one hover away rather than a paragraph under every question. The
 * control's name stays the whole label.
 */
function questionLabel(
  label: string,
  prominent: boolean,
  plain?: { ask: string; release: string },
): { label: ReactNode; about?: ReactNode } {
  // What the (i) holds stays in the label for a screen reader, and so in the control's name.
  const ask = (text: string, behind?: string) => (
    <span className={cn('block', prominent && 'text-sm font-medium leading-5 text-foreground')}>
      {text}
      {behind && <span className="sr-only"> {behind}</span>}
    </span>
  )
  if (plain)
    return {
      label: ask(plain.ask, `As the release words it: ${plain.release}`),
      about: (
        <InfoTip label="As the release words it" bubbleClassName="w-80">
          <span className="block font-medium">As the release words it</span>
          <span className="block">{plain.release}</span>
        </InfoTip>
      ),
    }
  if (!prominent) return { label }
  const split = splitQuestion(label)
  return {
    label: ask(split.ask, split.note),
    about: split.note ? (
      <InfoTip label="About this question" bubbleClassName="w-80">
        {split.note}
      </InfoTip>
    ) : undefined,
  }
}

export function Answer({
  question,
  instrument,
  value,
  hint,
  prominent = false,
  onChange,
}: {
  question: Question
  /** The release's instrument, for the plain wording of a fact it words as a statement. */
  instrument?: string
  value: Scalar | null
  hint?: ReactNode
  /** Shown as a question to answer (the worklist), not as a field among others. */
  prominent?: boolean
  onChange: (value: Scalar | undefined) => void
}) {
  const { fact } = question
  const unit = fact.unit && fact.type === 'number' ? ` (${fact.unit})` : ''
  const name = fact.label + unit
  const plain = instrument ? plainQuestion(instrument, fact.id) : undefined
  const { label, about } = questionLabel(
    name,
    prominent,
    plain ? { ask: plain + unit, release: fact.label } : undefined,
  )
  // In the worklist a yes or no takes one press; pressing the answer again takes it back.
  if (prominent && fact.type === 'boolean')
    return (
      <FormField label={label} description={hint} hintAction={about} group>
        <SegmentedControl
          label={name}
          variant="solid"
          fullWidth={false}
          className="self-start"
          value={value === null ? '' : String(value)}
          options={[
            { value: 'true', label: 'Yes' },
            { value: 'false', label: 'No' },
          ]}
          onChange={(v) => onChange(String(value) === v ? undefined : v === 'true')}
        />
      </FormField>
    )
  if (fact.type === 'boolean' || fact.type === 'choice') {
    const options = answerOptions(fact)
    return (
      <FormField label={label} description={hint} hintAction={about} group>
        <StyledSelect
          aria-label={name}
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
        hintAction={about}
        value={typeof value === 'number' ? value : null}
        min={fact.min}
        max={fact.max}
        updateOn="commit"
        onValueChange={(v) => onChange(v ?? undefined)}
      />
    )
  return (
    <FormField label={label} description={hint} hintAction={about}>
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
export function LinkedQuestion({
  question,
  instrument,
  shared,
  hint,
  prominent,
  onChange,
  onRecord,
}: {
  question: Question
  instrument?: string
  shared: Exclude<SharedQuestion, { kind: 'ask' }>
  hint?: ReactNode
  prominent?: boolean
  onChange: (value: Scalar | undefined, resolve?: boolean) => void
  onRecord: () => void
}) {
  const { fact } = question
  const [changing, setChanging] = useState(false)
  const shown = (instrument && plainQuestion(instrument, fact.id)) || fact.label
  if (shared.kind === 'conflict')
    return (
      <div className="space-y-1 rounded border border-warning/40 p-1.5 text-xs" data-testid="linked-question">
        <p className="font-medium">{shown}</p>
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
        instrument={instrument}
        value={shared.value}
        prominent={prominent}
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
      <p className="font-medium">{shown}</p>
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

/**
 * A question another answer settles (`followOns.ts`): its value, the answer it follows from, why behind the (i),
 * and a way to answer it oneself, which then stands.
 */
export function FollowedQuestion({
  question,
  instrument,
  follow,
  prominent,
  onChange,
}: {
  question: Question
  instrument: string
  follow: FollowOn
  prominent?: boolean
  onChange: (value: Scalar | undefined) => void
}) {
  const { fact } = question
  const [own, setOwn] = useState(false)
  if (own)
    return (
      <Answer
        question={question}
        instrument={instrument}
        value={null}
        prominent={prominent}
        hint={
          <>
            Until you answer, it reads {formatValue(fact, follow.value)}.{' '}
            <TextButton onClick={() => setOwn(false)}>Leave it</TextButton>
          </>
        }
        onChange={onChange}
      />
    )
  return (
    <div className="space-y-0.5 text-xs" data-testid="followed-question" data-fact={fact.id}>
      <p className="flex items-start gap-1.5">
        <span className="min-w-0">
          <span className="font-medium">{briefQuestion(instrument, fact)}</span>{' '}
          <span className="inline-block first-letter:uppercase">{formatValue(fact, follow.value)}</span>
        </span>
        <InfoTip label="Why this follows" bubbleClassName="w-80">
          {follow.why}
        </InfoTip>
      </p>
      <p className="text-muted-foreground">
        Follows from: {becauseText(follow)}. <TextButton onClick={() => setOwn(true)}>Answer it myself</TextButton>
      </p>
    </div>
  )
}

interface FindingProps {
  pack: Pack
  finding: Finding
  facts: FactSet
  date: string
  signals?: ExceptionSignal[]
  onClaim: (claim: Claim | undefined) => void
}

/** One badge fits a row: a claimed exception's standing says the rule was raised as well. */
export function FindingBadge({ pack, finding }: Pick<FindingProps, 'pack' | 'finding'>) {
  const exception = 'exception' in finding ? finding.exception : undefined
  // A raised rule that only names the law reaching the case reads as that, never as a rule to check (`ruleRoles.ts`).
  if (!exception && finding.status === 'review_required' && appliesNotice(pack.id, finding.rule))
    return (
      <Badge tone="neutral" size="sm">
        Applies
      </Badge>
    )
  if (!exception)
    return (
      <Badge tone={STATUS_TONE[finding.status]} size="sm">
        {STATUS_WORDS[finding.status]}
      </Badge>
    )
  const combined = isCombinedSizeException(pack.rules.find((r) => r.id === finding.rule)!.id, exception.id)
  return (
    <Badge tone={combined ? 'warning' : STANDING_TONE[exception.standing]} size="sm">
      {combined ? MANUAL_SIZE_EXCEPTION_LABEL : STANDING_WORDS[exception.standing]}
    </Badge>
  )
}

/** What a finding says: its provision, the finding and what to do, the policy beside it and the exception relied on. */
export function FindingStatement({ pack, finding, date, signals, onClaim }: Omit<FindingProps, 'facts'>) {
  const rule = pack.rules.find((r) => r.id === finding.rule)!
  const brief = legalKitFinding(pack, finding, date)
  const citation = brief.citations[0]
  return (
    <>
      <p>
        <Suspense
          fallback={
            <CitationSourceLink className="underline" href={citation.publisherUrl}>
              {citation.instrument}, {citation.provision}
            </CitationSourceLink>
          }
        >
          <ProvisionLink
            citation={{
              sourceUrl: citation.publisherUrl ?? finding.source.url,
              sourceTitle: citation.instrument,
              provision: citation.provision ?? finding.provision,
              rule: { pack: brief.packId, id: brief.ruleId, version: brief.packVersion },
            }}
          />
        </Suspense>
      </p>
      {brief.summary && <p className="font-medium">{brief.summary}</p>}
      {'actions' in finding &&
        finding.actions.map((a, i) => (
          <p key={i}>
            <span className="font-medium">{ACTION_KIND[a.kind]}:</span> {a.description}
          </p>
        ))}
      {/* Policy or a letter read beside the finding, the release's own or a reading aid's: never its legal basis. */}
      {contextBeside(pack, rule, date).map((c, i) => (
        <p key={`context-${i}`} className="text-muted-foreground">
          <span className="font-medium">Beside it, not law:</span> {c.note}{' '}
          <Suspense fallback={<span>{c.provision}</span>}>
            <ProvisionLink
              citation={{
                sourceUrl: c.source.url,
                sourceTitle: c.source.title,
                sourceId: c.source.id,
                provision: c.provision,
              }}
            />
          </Suspense>
        </p>
      ))}
      <ExceptionClaim pack={pack} rule={rule} finding={finding} date={date} signals={signals} onChange={onClaim} />
    </>
  )
}

/** How the evaluator reached a finding: each check with the answer it read, and the rule's flowchart. */
export function FindingTrace({
  pack,
  finding,
  facts,
  date,
}: Pick<FindingProps, 'pack' | 'finding' | 'facts' | 'date'>) {
  const rule = pack.rules.find((r) => r.id === finding.rule)!
  const brief = legalKitFinding(pack, finding, date, facts)
  const stages = brief.trace.filter((stage) => stage.phase !== 'exception')
  const supplied = new Map(brief.evidence.supplied.map((item) => [item.factId, item]))
  return (
    <>
      {stages.map((stage) => (
        <div key={stage.phase} className="space-y-1">
          <p className="font-medium">{stage.phase === 'scope' ? 'Applies when' : 'Triggers when'}</p>
          {stage.groups.map((group, g) => (
            <ul key={g} className="space-y-0.5 rounded bg-muted p-1.5">
              {stage.groups.length > 1 && <li className="text-muted-foreground">Either, case {g + 1}:</li>}
              {group.map(({ factId, ...check }, c) => {
                const line = describeCheck(pack, { fact: factId, ...check })
                const evidence = supplied.get(factId)?.reference
                return (
                  <li key={c} className="flex justify-between gap-2">
                    <span>
                      {line.asks}
                      <span className="text-muted-foreground" title={evidence}>
                        {' '}
                        · answer {line.answer}
                      </span>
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
    </>
  )
}

/** A finding as one folded row: its title and status, and everything about it inside. */
export function FindingRow(props: FindingProps) {
  return (
    <DisclosureRow
      title={props.finding.title}
      summary={<FindingBadge pack={props.pack} finding={props.finding} />}
      contentClassName="space-y-2 text-xs"
    >
      <FindingStatement {...props} />
      <FindingTrace {...props} />
    </DisclosureRow>
  )
}

/**
 * Policy and letters beside the findings they inform: each names the finding, its status and the
 * heading it sits under, so a reviewer sees which findings come from law and which text is guidance.
 * Beside a finding that is settled, it is folded away.
 */
export function BesideFindings({ items }: { items: BesideItem[] }) {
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
            citation={{
              sourceUrl: b.source.url,
              sourceTitle: b.source.title,
              sourceId: b.source.id,
              provision: b.context.provision,
            }}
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
