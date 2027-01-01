import { readCase } from '@/lib/legal/review/caseReading'
import { Fragment, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { DisclosureRow } from '@/components/ui/disclosure'
import { FORM_INPUT_CLASS, FormField, StyledSelect } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup, type StatItem } from '@/components/ui/stat-group'
import { TextButton } from '@/components/ui/text-button'
import type { Measurement } from '../../../packages/legal-rules/engine/spatialFacts'
import { releaseKey, type Pack, type Scalar } from '../../../packages/legal-rules/src/contract'
import { releaseWindow } from '../../../packages/legal-rules/src/releaseWindow'
import type { ExceptionSignal, ReviewCase } from '@/lib/legal/review/reviewCase'
import type { SuggestedAnswers } from '@/lib/legal/ground/caseOffers'
import { chooseRelease, DEFAULT_ENTERED_IN, instrumentOf, setClaim, setFact } from '@/lib/legal/review/caseEdits'
import { recordLinkedAnswer, setLinkedFact } from '@/lib/legal/review/linkedFacts'
import { changeReviewDate, moveToRelease, PROFILE_RELEASES } from '@/lib/legal/review/releaseHistory'
import {
  assumptionLine,
  assumptionText,
  dateGapText,
  lawAssumptions,
  type Question,
} from '@/lib/legal/review/questions'
import { worthDrawing } from '@/lib/legal/decisionSpine'
import { kindGroups } from '@/lib/legal/review/kindGroups'
import { topicSections } from '@/lib/legal/review/topics'
import { askedAs } from '@/lib/legal/review/questionWording'
import { becauseText } from '@/lib/legal/review/followOns'
import { formatValue } from '@/lib/legal/review/wording'
import { fomDateCheck, FOM_DATE_EVIDENCE_PREFIX } from '@/lib/legal/review/fomDates'
import { ApprovalReview } from './ApprovalReview'
import { FomDateEvidence } from './FomDateEvidence'
import { OfferHint } from './OfferHint'
import { ReviewByLaw } from './ReviewByLaw'
import { Answer, FollowedQuestion, LinkedQuestion } from './ReviewParts'
import { ReviewWorklist, type AnswerOptions, type WorkFilter } from './ReviewWorklist'

const DecisionFlowchart = lazy(() => import('./DecisionFlowchart').then((m) => ({ default: m.DecisionFlowchart })))

/** `todo`: the review as work to do, raised rules and open questions first. `law`: every rule under its kind of law. */
export type ReviewView = 'todo' | 'law'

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
  /**
   * What a map read would answer, by release key and fact id (`suggestedAnswers`): drawn as its own
   * route in the decision flow, never an answer.
   */
  suggestions?: SuggestedAnswers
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
  /** The view the review opens on. Both are always a click apart. */
  defaultView?: ReviewView
  /** In *To do*, only the first instrument's questions stand open; the next opens as they are answered. */
  oneAtATime?: boolean
  /** A line under the date, where a tool has another date it could be taken for (the year on a map). */
  dateNote?: ReactNode
  /** The timeline owns this date. */
  fixedDate?: boolean
  /** Signature of the geometry this case reviews. Omit for reviews without an approval pathway. */
  approvalFootprint?: string
  testId?: string
}

const windowText = (pack: Pack) => {
  const window = releaseWindow(pack)
  return window.from === window.through ? window.from : `${window.from} to ${window.through}`
}

/**
 * One review case: what the review comes to (a headline and four numbers) first, then its date, its
 * approval pathways (folded) and releases, and its rules in two orders. *To do* lists what a reviewer acts on: the rules raised, then the questions still
 * open with the rules each decides (`ReviewWorklist`). *All rules* is the complete record under
 * Acts, Regulations, Orders, and Policy and letters (`ReviewByLaw`). Only questions a rule is
 * waiting on are asked; the rest appear as the answers unlock them (`questions.ts`).
 */
export function CaseReview({
  library,
  instruments,
  review,
  onChange,
  measurements,
  hints = {},
  suggestions,
  caseLabel,
  signals,
  enteredIn = DEFAULT_ENTERED_IN,
  measures,
  defaultView = 'law',
  oneAtATime,
  dateNote,
  fixedDate,
  approvalFootprint,
  testId,
}: CaseReviewProps) {
  const [view, setView] = useState<ReviewView>(defaultView)
  const [filter, setFilter] = useState<WorkFilter | null>(null)
  /** The provision whose decision flow is open. Held here: an answer given in it re-orders both views. */
  const [flow, setFlow] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const { packs, problem, releases, gaps, askedBy, follows, atOdds, links, list, outcome } = readCase({
    library,
    instruments,
    review,
    measurements,
    measures,
    enteredIn,
  })
  const releaseOf = new Map(releases.map((r) => [r.pack, r]))
  const answer = (
    pack: Pack,
    q: Question,
    value: Scalar | null,
    { prominent = false, onAnswered, aside }: AnswerOptions = {},
  ) => {
    const shared = links.linked(pack, q)
    const dateCheck =
      !shared && pack.id === 'bc.forest-permits' && pack.facts.some((f) => f.id === 'bcts-fom-after-expiry')
        ? fomDateCheck(q.fact.id)
        : undefined
    const previousEvidence = dateCheck
      ? review.sets[releaseKey(pack)]?.facts.find((f) => f.id === dateCheck)?.evidence
      : undefined
    const savedDates = previousEvidence?.startsWith(FOM_DATE_EVIDENCE_PREFIX)
      ? previousEvidence.slice(FOM_DATE_EVIDENCE_PREFIX.length)
      : undefined
    const change = (v: Scalar | undefined, resolve?: boolean) => {
      onAnswered?.()
      onChange(
        setLinkedFact(review, packs, pack, q.fact.id, v, {
          resolve,
          enteredIn,
          evidence: savedDates ? `Entered in ${enteredIn}` : undefined,
        }),
      )
    }
    const follow = q.state === 'follows' && follows.find((f) => f.pack.id === pack.id && f.fact.id === q.fact.id)
    if (follow)
      return (
        <FollowedQuestion
          key={q.fact.id}
          question={q}
          instrument={pack.id}
          follow={follow}
          prominent={prominent}
          onChange={(v) => change(v)}
        />
      )
    if (shared && shared.kind !== 'ask')
      return (
        <LinkedQuestion
          key={q.fact.id}
          question={q}
          instrument={pack.id}
          shared={shared}
          hint={hints[q.fact.id]}
          prominent={prominent}
          onChange={change}
          onRecord={() =>
            'under' in shared && onChange(recordLinkedAnswer(review, packs, pack, q.fact.id, shared.under, enteredIn))
          }
        />
      )
    const also = shared?.also.map((p) => p.title).join(' and ')
    const bctsTenure = 'BC Timber Sales, under a timber sale licence'
    const offerTimberSale =
      pack.id === 'bc.forest-permits' &&
      q.fact.id === 'tenure' &&
      value == null &&
      review.approval?.context.tenure === 'timber-sale' &&
      q.fact.choices?.includes(bctsTenure)
    const hint = offerTimberSale ? (
      <>
        {hints[q.fact.id]}
        <OfferHint
          shown={bctsTenure}
          basis="From the case’s tenure for this activity. Confirm the same licence authorizes the block before using it."
          answered={false}
          onUse={() => change(bctsTenure)}
        />
      </>
    ) : (
      hints[q.fact.id]
    )
    return (
      <Fragment key={q.fact.id}>
        <Answer
          question={q}
          instrument={pack.id}
          value={value}
          prominent={prominent}
          // One line under the control: what a tool or the map offers, the other instruments the answer reaches
          // (named behind their (i)), and at its end what answering is worth. Each stood on a line of its own.
          hint={
            hint || also || aside ? (
              <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                {hint && <span className="min-w-0">{hint}</span>}
                {/* Beside what the answer decides, whose (i) names those instruments, it would say so twice. */}
                {also && !aside && (
                  <InfoTip
                    showLabel
                    label={`Also answers ${shared!.also.length === 1 ? '1 other' : `${shared!.also.length} others`}`}
                  >
                    Also answers {also}, which {shared!.also.length === 1 ? 'asks' : 'ask'} the same.
                  </InfoTip>
                )}
                {aside && <span className="ml-auto shrink-0">{aside}</span>}
              </span>
            ) : undefined
          }
          onChange={(v) => change(v)}
        />
        {dateCheck && (
          <FomDateEvidence
            key={releaseKey(pack)}
            fact={dateCheck}
            saved={savedDates}
            onRecord={(next, evidence) => {
              if (next !== null) onAnswered?.()
              onChange(setFact(review, pack, dateCheck, next, FOM_DATE_EVIDENCE_PREFIX + evidence, enteredIn))
            }}
          />
        )}
      </Fragment>
    )
  }
  const onClaim = (pack: Pack, rule: string, claim: Parameters<typeof setClaim>[3]) =>
    onChange(setClaim(review, pack, rule, claim))

  // A tile shows its part of the worklist alone; pressed again, the whole list.
  const { counts } = list
  const tile = (part: WorkFilter, item: StatItem): StatItem => ({
    ...item,
    // Four tiles across a sidebar: "Not assessed" takes two lines there rather than losing its end.
    className: 'px-1',
    wrapLabel: true,
    pressed: view === 'todo' && filter === part,
    onToggle: () => {
      const activating = !(view === 'todo' && filter === part)
      setFilter(activating ? part : null)
      setView('todo')
      // A tile filters the list below it: bring the list into view, or the click looks like it did nothing.
      if (activating) {
        window.requestAnimationFrame(() => {
          const list = rootRef.current?.querySelector<HTMLElement>('[data-testid="review-worklist"]')
          if (!list || list.getBoundingClientRect().top < window.innerHeight * 0.6) return
          const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
          list.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' })
        })
      }
    },
  })
  // Releases that do not cover the date at all, apart from those that only lost a repealed part.
  const undated = gaps.filter((g) => g.side !== 'ended')
  const ended = gaps.filter((g) => g.side === 'ended')
  // Each release's provisions worth a decision flow. One that does not cover the date assessed nothing to draw.
  const chartTopicsOf = new Map(
    releases
      .filter((r) => !undated.some((g) => g.pack === r.pack))
      .map((r) => [
        r.pack,
        topicSections(r.pack, askedBy.get(releaseKey(r.pack))!, r.findings, caseLabel)
          .map((x) => ({ id: x.topic.id, label: x.topic.label, rules: x.findings.map((f) => f.rule) }))
          .filter((t) => worthDrawing(r.pack, t.rules)),
      ]),
  )
  const flowId = (pack: Pack, topic: string) => `${releaseKey(pack)}:${topic}`
  const charts = list.packs.flatMap((pack) =>
    (chartTopicsOf.get(pack) ?? []).map((t) => ({
      ...t,
      id: flowId(pack, t.id),
      pack,
      waiting: releaseOf.get(pack)!.findings.filter((f) => f.status === 'missing_evidence' && t.rules.includes(f.rule))
        .length,
    })),
  )
  const chart = charts.find((c) => c.id === flow)
  /** The decision flow holding a question's rules, where one is worth drawing. */
  const flowFor = (pack: Pack, rules: readonly string[]) =>
    (chartTopicsOf.get(pack) ?? []).find((t) => t.rules.some((r) => rules.includes(r)))
  const settled = counts.notTriggered + counts.notApplicable
  const tiles: StatItem[] = [
    tile('raised', {
      label: 'Raised',
      value: counts.raised,
      note: 'for review',
      tone: counts.raised ? 'warning' : 'muted',
      toggleLabel: `Raised for review: ${counts.raised}. Show only these.`,
    }),
    tile('questions', {
      label: 'Questions',
      value: counts.questions,
      note: `${counts.openRules} rule${counts.openRules === 1 ? ' waits' : 's wait'}`,
      tone: counts.questions ? 'primary' : 'muted',
      toggleLabel: `Questions to answer: ${counts.questions}. Show only these.`,
    }),
    tile('notAssessed', {
      label: 'Not assessed',
      value: counts.notAssessed,
      note: 'on this date',
      tone: counts.notAssessed ? 'default' : 'muted',
      toggleLabel: `Rules not assessed on this date: ${counts.notAssessed}. Show only these.`,
    }),
    tile('settled', {
      label: 'Settled',
      value: settled,
      note: `of ${counts.rules} rules`,
      tone: settled ? 'success' : 'muted',
      toggleLabel: `Settled rules: ${settled}. Show only these.`,
    }),
  ]
  const assumed = lawAssumptions(review.date, packs)
  const used = instruments.filter((i) => review.selected.some((k) => instrumentOf(k) === i)).length
  return (
    <div ref={rootRef} className="space-y-3" data-testid={testId} data-review-view={view}>
      {problem && <InlineAlert tone="error">{problem}</InlineAlert>}
      {!problem && (
        <div className="space-y-2">
          <div className="space-y-0.5" data-testid="review-outcome" data-outcome={outcome.kind}>
            <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <span className="min-w-0">{outcome.headline}</span>
              <InfoTip label="What to do next">
                <ol className="list-decimal space-y-1 pl-4">
                  {outcome.next.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </InfoTip>
            </p>
          </div>
          <StatGroup
            variant="tiles"
            size="sm"
            items={tiles}
            aria-label="What the review comes to"
            className="gap-1.5"
          />
        </div>
      )}
      <div className="space-y-2">
        <FormField
          label="Legal assessment date"
          description={dateNote}
          className="w-44"
          hintAction={
            <InfoTip label="About the legal assessment date">
              The case is read as the law stood on this date. Each instrument uses the release whose stored text was in
              force then; changing the date moves each to the release that holds it. An instrument with no release for
              the date is not assessed, which is not the same as not applying.
            </InfoTip>
          }
        >
          <input
            type="date"
            className={FORM_INPUT_CLASS}
            value={review.date}
            readOnly={fixedDate}
            onChange={(e) =>
              e.target.value && onChange(changeReviewDate(review, e.target.value, PROFILE_RELEASES, library))
            }
          />
        </FormField>
        {assumed.length > 0 && (
          <p className="flex items-start gap-1 text-xs text-muted-foreground" data-testid="review-assumption">
            <span>{assumptionLine(assumed)}</span>
            <InfoTip label="About this assumption">
              These rules are assessed on the text last checked. Confirm it is still the law before relying on it.
              {assumed
                .filter((a) => a.changed.length)
                .map((a) => ` ${assumptionText(a)}`)
                .join('')}
            </InfoTip>
          </p>
        )}
        {approvalFootprint !== undefined && (
          <ApprovalReview
            approval={review.approval}
            date={review.date}
            footprint={approvalFootprint}
            onChange={(approval) => onChange({ ...review, approval })}
          />
        )}
        <DisclosureRow
          title="Releases in use"
          summary={[
            `${used}`,
            undated.length > 0 && `${undated.length} not covering the date`,
            ended.length > 0 && `${ended.length} with repealed parts`,
            assumed.length > 0 && `${assumed.length} assumed unchanged`,
            !gaps.length && !assumed.length && 'each covers the date',
          ]
            .filter(Boolean)
            .join(' · ')}
          contentClassName="space-y-2"
        >
          {instruments.map((instrument) => {
            const options = library.filter((p) => p.id === instrument)
            const chosen = review.selected.find((k) => instrumentOf(k) === instrument) ?? ''
            return (
              <FormField key={instrument} label={options[0]?.title ?? instrument} group>
                <StyledSelect
                  aria-label={`Release of ${options[0]?.title ?? instrument}`}
                  value={chosen}
                  options={[
                    { value: '', label: 'Not used' },
                    ...options.map((p) => ({ value: releaseKey(p), label: `Release ${p.version} · ${windowText(p)}` })),
                  ]}
                  onValueChange={(key) =>
                    onChange(chooseRelease(review, instrument, options.find((p) => releaseKey(p) === key) ?? null))
                  }
                />
              </FormField>
            )
          })}
          <p className="text-2xs text-muted-foreground">
            Other releases are installed on the{' '}
            <a className="underline" href="/dev/legal-rules">
              legal rules page
            </a>
            .
          </p>
        </DisclosureRow>
      </div>
      {!problem && (
        <SegmentedControl<ReviewView>
          label="Order of the review"
          size="sm"
          value={view}
          onChange={(next) => {
            setView(next)
            setFilter(null)
          }}
          options={[
            { value: 'todo', label: 'To do', title: 'The rules raised and the questions still open, first' },
            { value: 'law', label: 'All rules, by law', title: 'Every rule under its Act, regulation or order' },
          ]}
        />
      )}
      {!problem &&
        atOdds.map((f) => (
          <InlineAlert key={`${f.pack.id}:${f.fact.id}`} tone="warning">
            <span data-testid="answers-at-odds">
              {askedAs(f.pack.id, f.fact)} you answered {formatValue(f.fact, f.given)}, but another answer points to{' '}
              {formatValue(f.fact, f.value)} ({becauseText(f)}). {f.why} Your answer stands until you change it.{' '}
              <TextButton
                onClick={() => onChange(setLinkedFact(review, packs, f.pack, f.fact.id, f.value, { enteredIn }))}
              >
                Change it to {formatValue(f.fact, f.value)}
              </TextButton>
            </span>
          </InlineAlert>
        ))}
      {!problem && view === 'todo' && (
        <ReviewWorklist
          list={list}
          date={review.date}
          selected={review.selected}
          library={library}
          filter={filter}
          onClearFilter={() => setFilter(null)}
          signals={signals}
          enteredIn={enteredIn}
          oneAtATime={oneAtATime}
          factsOf={(pack) => releaseOf.get(pack)!.facts}
          questionOf={(pack, id) => askedBy.get(releaseKey(pack))?.find((q) => q.fact.id === id)}
          answer={answer}
          onFlow={(pack, rules) => {
            const topic = flowFor(pack, rules)
            return topic && (() => setFlow(flowId(pack, topic.id)))
          }}
          onClaim={onClaim}
          onMove={(target) => onChange(moveToRelease(review, target, library))}
          onShowAll={() => {
            setView('law')
            setFilter(null)
          }}
        />
      )}
      {!problem && view === 'law' && (
        <>
          {undated.length > 0 && (
            <InlineAlert tone="warning" title="Not assessed on this date">
              <span data-testid="review-date-gaps">
                {undated.length === 1 ? 'One release does not' : `${undated.length} releases do not`} cover the legal
                assessment date {review.date}:{' '}
                {undated
                  .map((g) => {
                    const window = releaseWindow(g.pack)
                    return `${g.pack.title} ${g.pack.version} (${window.from} to ${window.through})`
                  })
                  .join('; ')}
                . Their rules were not assessed, which is not the same as not applying.
              </span>
            </InlineAlert>
          )}
          {ended.length > 0 && (
            <InlineAlert tone="warning" title="Repealed or withdrawn">
              {ended.map((g) => (
                <span key={releaseKey(g.pack)} className="block">
                  {dateGapText(g)}
                </span>
              ))}
            </InlineAlert>
          )}
          <ReviewByLaw
            // Under four headings by the kind of instrument each rule rests on (`kindGroups.ts`).
            groups={kindGroups(
              releases.map((r) => ({
                pack: r.pack,
                questions: askedBy.get(releaseKey(r.pack))!,
                findings: r.findings,
              })),
              caseLabel,
              { date: review.date },
            )}
            releaseOf={releaseOf}
            askedBy={askedBy}
            gaps={gaps}
            // The flow lists every provision of the release worth drawing, whatever heading it is under.
            chartTopicsOf={chartTopicsOf}
            onFlow={(pack, topic) => setFlow(flowId(pack, topic))}
            links={links}
            date={review.date}
            signals={signals}
            enteredIn={enteredIn}
            answer={answer}
            onClaim={onClaim}
          />
        </>
      )}
      {chart && (
        <Suspense fallback={null}>
          <DecisionFlowchart
            answers={Object.fromEntries(releaseOf.get(chart.pack)!.facts.facts.map((f) => [f.id, f.value]))}
            notes={Object.fromEntries(
              askedBy
                .get(releaseKey(chart.pack))!
                .flatMap((q) =>
                  q.state === 'measured'
                    ? [[q.fact.id, `Measured in ${enteredIn}`]]
                    : q.state === 'follows'
                      ? [[q.fact.id, 'Follows from another answer']]
                      : [],
                ),
            )}
            suggested={suggestions?.[releaseKey(chart.pack)]}
            charts={charts}
            chart={chart}
            onChart={setFlow}
            onAnswer={(fact, value) =>
              onChange(setLinkedFact(review, packs, chart.pack, fact.id, value, { enteredIn }))
            }
            question={(fact) => {
              const q = askedBy.get(releaseKey(chart.pack))!.find((x) => x.fact.id === fact.id)
              const held = releaseOf.get(chart.pack)!.facts.facts.find((f) => f.id === fact.id)
              if (!q || q.state === 'measured')
                return (
                  <p className="text-xs">
                    <span className="font-medium">{askedAs(chart.pack.id, fact)}</span>{' '}
                    {formatValue(fact, held?.value ?? null)}
                    <span className="block text-muted-foreground">Measured in {enteredIn}</span>
                  </p>
                )
              return answer(chart.pack, q, held?.value ?? null, { prominent: true })
            }}
            onClose={() => setFlow(null)}
          />
        </Suspense>
      )}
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
