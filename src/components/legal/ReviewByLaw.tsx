import { askedAs } from '@/lib/legal/review/questionWording'
import { lazy, Suspense, type ReactNode } from 'react'
import { DisclosureRow } from '@/components/ui/disclosure'
import { InlineAlert } from '@/components/ui/map-panels'
import { ToolDisclosure } from '@/components/ui/tool-section'
import { releaseKey, type Claim, type Fact, type Pack, type Scalar } from '../../../packages/legal-rules/src/contract'
import { dateGapText, findingCounts, type DateGap, type Question } from '@/lib/legal/review/questions'
import type { ExceptionSignal } from '@/lib/legal/review/reviewCase'
import type { SuggestedAnswers } from '@/lib/legal/ground/caseOffers'
import { REVIEW_GROUP_LABEL, type KindGroup } from '@/lib/legal/review/kindGroups'
import { formatValue } from '@/lib/legal/review/wording'
import type { ReleaseReport, ReviewLinks } from '@/lib/legal/review/worklist'
import { BesideFindings, FindingRow } from './ReviewParts'

const DecisionFlowchart = lazy(() => import('./DecisionFlowchart').then((m) => ({ default: m.DecisionFlowchart })))

export interface ReviewByLawProps {
  groups: KindGroup[]
  releaseOf: ReadonlyMap<Pack, ReleaseReport>
  askedBy: ReadonlyMap<string, Question[]>
  gaps: DateGap[]
  /** Each release's provisions, for its decision flowchart. */
  chartTopicsOf: ReadonlyMap<Pack, { id: string; label: string; rules: string[] }[]>
  links: ReviewLinks
  /** What a map read would answer, by release key: drawn in the flowcharts beside the answers. */
  suggestions?: SuggestedAnswers
  date: string
  signals?: ExceptionSignal[]
  enteredIn: string
  answer: (pack: Pack, question: Question, value: Scalar | null) => ReactNode
  onClaim: (pack: Pack, rule: string, claim: Claim | undefined) => void
}

/**
 * Every rule of the review, the complete record: under four headings by the kind of instrument each
 * rule rests on (`kindGroups.ts`), then by release and provision, each with its questions, its
 * findings and its decision flowchart.
 */
export function ReviewByLaw({
  groups,
  releaseOf,
  askedBy,
  gaps,
  chartTopicsOf,
  links: { linked, waiting },
  suggestions,
  date,
  signals,
  enteredIn,
  answer,
  onClaim,
}: ReviewByLawProps) {
  return (
    <>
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
            const counts = findingCounts(release.findings, pack.id)
            const gap = gaps.find((g) => g.pack === pack)
            const facts = release.facts
            const value = (fact: Fact) => facts.facts.find((f) => f.id === fact.id)?.value ?? null
            const answers = Object.fromEntries(facts.facts.map((f) => [f.id, f.value]))
            const chartTopics = chartTopicsOf.get(pack)!
            const suggested = suggestions?.[releaseKey(pack)]
            const elsewhere = alsoUnder.map((g) => REVIEW_GROUP_LABEL[g]).join(' and ')
            const Wrap = first ? 'section' : 'div'
            return (
              <Wrap
                key={`${group.group}:${releaseKey(pack)}`}
                // Long provision titles wrap in a narrow panel instead of widening it.
                className="space-y-1 [&_section>div>button>span:first-child]:shrink"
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
                      {counts.exception ? ` (${counts.exception} relying on an exception)` : ''}
                      {counts.applies
                        ? ` · ${counts.applies} ${counts.applies === 1 ? 'says' : 'say'} a law applies`
                        : ''}{' '}
                      · {counts.open} need an answer · {counts.clear} not triggered · {counts.notApplicable} do not
                      apply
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
                  // Rules whose question is asked under another provision or instrument: waiting, not settled.
                  const held = open.length ? 0 : active.length - reviewing
                  const summary =
                    [
                      open.length ? `${open.length} to answer` : '',
                      reviewing ? `${reviewing} need${reviewing === 1 ? 's' : ''} review` : '',
                      held ? `${held} waiting on an answer asked elsewhere` : '',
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
                              suggested={suggested}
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
                            <span className="font-medium">{askedAs(pack.id, q.fact)}</span>{' '}
                            {formatValue(q.fact, value(q.fact))}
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
                          date={date}
                          signals={signals}
                          onClaim={(claim) => onClaim(pack, f.rule, claim)}
                        />
                      ))}
                      {unassessed.map((f) => (
                        <FindingRow
                          key={f.rule}
                          pack={pack}
                          finding={f}
                          facts={facts}
                          date={date}
                          onClaim={(claim) => onClaim(pack, f.rule, claim)}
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
                              date={date}
                              onClaim={(claim) => onClaim(pack, f.rule, claim)}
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
    </>
  )
}
