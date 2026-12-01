import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { InlineAlert } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import {
  releaseKey,
  type Claim,
  type FactSet,
  type Pack,
  type Scalar,
} from '../../../packages/legal-rules/src/contract'
import { releaseWindow } from '../../../packages/legal-rules/src/releaseWindow'
import type { Question } from '@/lib/legal/review/questions'
import type { ExceptionSignal } from '@/lib/legal/review/reviewCase'
import { dateCoverage, dateCoverageText, PROFILE_RELEASES } from '@/lib/legal/review/releaseHistory'
import { formatValue } from '@/lib/legal/review/wording'
import type { DecidedRule, Worklist } from '@/lib/legal/review/worklist'
import { cn } from '@/lib/utils'
import { FindingBadge, FindingRow, FindingStatement, FindingTrace } from './ReviewParts'

/** The part of the worklist a summary tile shows on its own. */
export type WorkFilter = 'raised' | 'questions' | 'notAssessed' | 'settled'

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

/** A fold whose content is built the first time it opens: a long list costs nothing while it stays shut. */
function LazyFold({ title, summary, children }: { title: string; summary?: ReactNode; children: () => ReactNode }) {
  const [opened, setOpened] = useState(false)
  return (
    <DisclosureRow title={title} summary={summary} onOpenChange={(open) => open && setOpened(true)}>
      {opened && children()}
    </DisclosureRow>
  )
}

function Heading({ children, count, note }: { children: ReactNode; count?: number; note?: ReactNode }) {
  return (
    <div>
      <h4 className="flex items-baseline gap-1.5 text-sm font-semibold text-foreground">
        {children}
        {count !== undefined && <span className="font-normal tabular-nums text-muted-foreground">{count}</span>}
      </h4>
      {note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
    </div>
  )
}

const SHOWN_RULES = 3

/** The rules a question decides, the first few named: what answering it is worth. */
function Decides({ rules, pack }: { rules: DecidedRule[]; pack: Pack }) {
  const [all, setAll] = useState(false)
  if (!rules.length) return null
  const shown = all ? rules : rules.slice(0, SHOWN_RULES)
  const elsewhere = new Set(rules.filter((r) => r.pack !== pack).map((r) => r.pack.title))
  return (
    <p className="text-xs text-muted-foreground" data-testid="question-decides">
      <span className="font-medium text-foreground">Decides {plural(rules.length, 'rule')}</span>
      {elsewhere.size > 0 && <>, some under {[...elsewhere].join(' and ')}</>}: {shown.map((r) => r.title).join(' · ')}
      {rules.length > SHOWN_RULES && (
        <>
          {' '}
          <TextButton onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `and ${rules.length - SHOWN_RULES} more`}
          </TextButton>
        </>
      )}
    </p>
  )
}

export interface AnswerOptions {
  /** Shown as a question to answer, not a field among others. */
  prominent?: boolean
  /** Called as the reviewer changes the answer, before the review changes. */
  onAnswered?: () => void
}

/**
 * The questions shown under one release: the open ones in the worklist's order, with those answered
 * since the list opened kept where they were, so a row never leaves from under the pointer and a
 * slip is put right in place. A question an answer has just opened goes directly below it.
 */
export function shownQuestions(
  open: readonly string[],
  /** The order shown when the reviewer last answered under this release; absent before that. */
  kept: readonly string[] | undefined,
  /** The question last answered, when it is this release's. */
  last: string | undefined,
  stillListed: (id: string) => boolean,
): string[] {
  if (!kept) return [...open]
  const shown = kept.filter((id) => open.includes(id) || stillListed(id))
  const added = open.filter((id) => !shown.includes(id))
  const at = last ? shown.indexOf(last) : -1
  return at < 0 ? [...shown, ...added] : [...shown.slice(0, at + 1), ...added, ...shown.slice(at + 1)]
}

export interface ReviewWorklistProps {
  list: Worklist
  date: string
  /** The releases the case uses, by `releaseKey`, and every release this browser has. */
  selected: readonly string[]
  library: readonly Pack[]
  /** One part shown alone, chosen on the summary tiles; null shows the whole list. */
  filter: WorkFilter | null
  onClearFilter: () => void
  signals?: ExceptionSignal[]
  enteredIn: string
  factsOf: (pack: Pack) => FactSet
  /** A release's question by fact id, open or answered. */
  questionOf: (pack: Pack, id: string) => Question | undefined
  /** The control for one question, as the review asks it (`CaseReview`). */
  answer: (pack: Pack, question: Question, value: Scalar | null, options?: AnswerOptions) => ReactNode
  onClaim: (pack: Pack, rule: string, claim: Claim | undefined) => void
  /** Reads the case against another release of the same instrument. */
  onMove: (target: Pack) => void
  /** Opens the full record, every rule under its kind of law. */
  onShowAll: () => void
}

/**
 * A review as work to do: the rules raised first, then the questions still open, each with the
 * rules it decides, then what could not be assessed on the date and what is settled. It lists the
 * same findings as the full record (`ReviewByLaw`) in the order a reviewer acts on them.
 */
export function ReviewWorklist({
  list,
  date,
  selected,
  library,
  filter,
  onClearFilter,
  signals,
  enteredIn,
  factsOf,
  questionOf,
  answer,
  onClaim,
  onMove,
  onShowAll,
}: ReviewWorklistProps) {
  const { counts } = list
  const show = (part: WorkFilter) => !filter || filter === part
  const valueOf = (pack: Pack, q: Question) => factsOf(pack).facts.find((f) => f.id === q.fact.id)?.value ?? null
  const settledCount = counts.notTriggered + counts.notApplicable
  // Where each release's questions stood when one of them was last answered (`shownQuestions`).
  const [kept, setKept] = useState<{ order: Record<string, string[]>; last?: { key: string; id: string } }>({
    order: {},
  })
  const openOf = new Map(list.open.map((g) => [g.pack, g.questions]))
  const groups = list.packs
    .map((pack) => {
      const key = releaseKey(pack)
      const open = openOf.get(pack) ?? []
      const ids = shownQuestions(
        open.map((w) => w.question.fact.id),
        kept.order[key],
        kept.last?.key === key ? kept.last.id : undefined,
        (id) => questionOf(pack, id)?.state === 'answered',
      )
      return { pack, key, ids, open }
    })
    .filter((g) => g.ids.length > 0)
  const done = !counts.raised && !counts.questions && !counts.openRules
  return (
    <div className="space-y-4" data-testid="review-worklist">
      {filter && (
        <p className="flex items-center justify-between gap-2 rounded-md bg-muted px-2 py-1 text-xs">
          <span>
            Showing only{' '}
            {
              {
                raised: 'the rules raised for review',
                questions: 'the questions to answer',
                notAssessed: 'what was not assessed on this date',
                settled: 'the settled rules',
              }[filter]
            }
            .
          </span>
          <TextButton onClick={onClearFilter}>Show everything</TextButton>
        </p>
      )}

      {show('raised') && (
        <section className="space-y-2" aria-label="Raised for review" data-worklist="raised">
          <Heading
            count={counts.raised}
            note={
              counts.raised
                ? 'A raised rule asks for review. It does not say the case fails, and an exception relied on stays a claim.'
                : undefined
            }
          >
            Raised for review
          </Heading>
          {list.raised.map(({ pack, finding }) => (
            <article
              key={`${releaseKey(pack)}:${finding.rule}`}
              className="space-y-2 rounded-md border border-border bg-card p-2.5 text-xs"
              data-raised={finding.rule}
            >
              <header className="space-y-0.5">
                <p className="text-2xs text-muted-foreground">{pack.title}</p>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-sm font-semibold text-foreground">{finding.title}</span>
                  <FindingBadge pack={pack} finding={finding} />
                </p>
              </header>
              <FindingStatement
                pack={pack}
                finding={finding}
                signals={signals}
                onClaim={(claim) => onClaim(pack, finding.rule, claim)}
              />
              <LazyFold title="How this was reached" summary="The checks, their answers and the rule’s flowchart">
                {() => <FindingTrace pack={pack} finding={finding} facts={factsOf(pack)} date={date} />}
              </LazyFold>
            </article>
          ))}
          {!counts.raised && (
            <p className="text-xs text-muted-foreground">
              {done && !counts.notAssessed
                ? 'Nothing is raised, and no rule waits on an answer.'
                : 'No rule is raised on the answers given so far.'}
            </p>
          )}
        </section>
      )}

      {show('questions') && (
        <section className="space-y-2" aria-label="Questions to answer" data-worklist="questions">
          <Heading
            count={counts.questions}
            note={
              counts.questions
                ? `${plural(counts.openRules, 'rule waits', 'rules wait')} on these. Under each instrument, the question that decides the most rules is first; an answer can settle rules or open the next question.`
                : undefined
            }
          >
            Questions to answer
          </Heading>
          {groups.map(({ pack, key, ids, open }) => (
            <section key={key} className="rounded-md border border-border bg-card" aria-label={pack.title}>
              <h5 className="flex items-start justify-between gap-2 border-b border-border px-2.5 py-2 text-xs font-semibold text-foreground">
                <span className="min-w-0">{pack.title}</span>
                <span className="shrink-0 font-normal tabular-nums text-muted-foreground">
                  {open.length ? plural(open.length, 'question') : 'answered'}
                </span>
              </h5>
              <div className="space-y-3 p-2.5">
                {ids.map((id, i) => {
                  const work = open.find((w) => w.question.fact.id === id)
                  const question = work?.question ?? questionOf(pack, id)
                  if (!question) return null
                  return (
                    <div
                      key={id}
                      className={cn('space-y-1.5', i > 0 && 'border-t border-border pt-3')}
                      data-question={id}
                    >
                      {answer(pack, question, valueOf(pack, question), {
                        prominent: true,
                        onAnswered: () => setKept((k) => ({ order: { ...k.order, [key]: ids }, last: { key, id } })),
                      })}
                      {work ? (
                        <Decides rules={work.decides} pack={pack} />
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          Answered. It stays here until you leave this list.
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>
          ))}
          {!counts.questions && (
            <p className="text-xs text-muted-foreground">
              {counts.openRules
                ? `${plural(counts.openRules, 'rule waits', 'rules wait')} on a figure this tool has not measured yet.`
                : 'No rule is waiting on an answer.'}
            </p>
          )}
          {list.measured.length > 0 && (
            <div className="space-y-1 rounded-md border border-border bg-card p-2.5 text-xs">
              <p className="font-medium">Measured in {enteredIn}</p>
              {list.measured.flatMap(({ pack, facts, questions }) =>
                questions.map((q) => (
                  <p key={`${releaseKey(pack)}:${q.fact.id}`}>
                    <span className="font-medium">{q.fact.label}:</span> {formatValue(q.fact, valueOf(pack, q))}
                    <span className="block text-muted-foreground">
                      {facts.facts.find((f) => f.id === q.fact.id)?.evidence}
                    </span>
                  </p>
                )),
              )}
            </div>
          )}
          {counts.answered > 0 && (
            <LazyFold title={`Answers given (${counts.answered})`} summary="Open to change one">
              {() => (
                <div className="space-y-3">
                  {list.answered.map(({ pack, questions }) => (
                    <div key={releaseKey(pack)} className="space-y-2">
                      <p className="text-2xs font-medium text-muted-foreground">{pack.title}</p>
                      {questions.map((q) => answer(pack, q, valueOf(pack, q)))}
                    </div>
                  ))}
                </div>
              )}
            </LazyFold>
          )}
        </section>
      )}

      {show('notAssessed') && list.notAssessed.length > 0 && (
        <section className="space-y-2" aria-label="Not assessed on this date" data-worklist="not-assessed">
          <Heading count={counts.notAssessed}>Not assessed on this date</Heading>
          <InlineAlert tone="warning">
            <span data-testid="review-date-gaps">
              {list.notAssessed.length === 1 ? 'One release does not' : `${list.notAssessed.length} releases do not`}{' '}
              cover the legal assessment date {date}. Their {plural(counts.notAssessed, 'rule was', 'rules were')} not
              assessed, which is not the same as not applying.
            </span>
          </InlineAlert>
          <ul className="space-y-2">
            {list.notAssessed.map(({ gap, findings }) => {
              const window = releaseWindow(gap.pack)
              const chosen = selected.find((k) => k === releaseKey(gap.pack))
              const coverage = dateCoverage(date, gap.pack.id, chosen, PROFILE_RELEASES, library)
              return (
                <li
                  key={releaseKey(gap.pack)}
                  className="space-y-1 rounded-md border border-border bg-card p-2.5 text-xs"
                  data-gap={releaseKey(gap.pack)}
                >
                  <p className="font-medium text-foreground">{gap.pack.title}</p>
                  <p className="text-muted-foreground">
                    Release {gap.pack.version} covers{' '}
                    {window.from === window.through ? window.from : `${window.from} to ${window.through}`}.{' '}
                    {dateCoverageText(coverage, date)}
                  </p>
                  {coverage.kind === 'other' && (
                    <Button size="xs" variant="outline" onClick={() => onMove(coverage.holds)}>
                      Read it on release {coverage.holds.version}
                    </Button>
                  )}
                  <LazyFold title={`${plural(findings.length, 'rule')} not assessed`}>
                    {() => (
                      <ul className="space-y-0.5 text-muted-foreground">
                        {findings.map((f) => (
                          <li key={f.rule}>
                            <span className="text-foreground">{f.title}</span> · {f.provision}
                          </li>
                        ))}
                      </ul>
                    )}
                  </LazyFold>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {show('settled') && (
        <section className="space-y-1" aria-label="Settled" data-worklist="settled">
          <Heading
            count={settledCount}
            note={
              settledCount
                ? `${plural(counts.notTriggered, 'rule')} not triggered and ${counts.notApplicable} not applying, on the answers given.`
                : undefined
            }
          >
            Settled
          </Heading>
          {list.settled.map(({ pack, findings }) => (
            <LazyFold key={releaseKey(pack)} title={pack.title} summary={plural(findings.length, 'rule')}>
              {() =>
                findings.map((f) => (
                  <FindingRow
                    key={f.rule}
                    pack={pack}
                    finding={f}
                    facts={factsOf(pack)}
                    date={date}
                    onClaim={(claim) => onClaim(pack, f.rule, claim)}
                  />
                ))
              }
            </LazyFold>
          ))}
          {!settledCount && <p className="text-xs text-muted-foreground">No rule is settled yet.</p>}
        </section>
      )}

      <p className="border-t border-border pt-2 text-xs text-muted-foreground">
        {plural(counts.rules, 'rule')} in all.{' '}
        <TextButton onClick={onShowAll}>See every rule under its Act, regulation or order</TextButton>, with its
        provision’s decision flowchart.
      </p>
    </div>
  )
}
