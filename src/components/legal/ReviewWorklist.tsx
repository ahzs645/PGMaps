import { askedAs } from '@/lib/legal/review/questionWording'
import { useDeferredValue, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert, SearchInput } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import {
  releaseKey,
  type Claim,
  type FactSet,
  type Pack,
  type Scalar,
} from '../../../packages/legal-rules/src/contract'
import { releaseWindow } from '../../../packages/legal-rules/src/releaseWindow'
import { dateGapText, type Question } from '@/lib/legal/review/questions'
import {
  filterQuery,
  matchesQuery,
  QUESTION_FILTER_FROM,
  questionSearchText,
  rulesOf,
} from '@/lib/legal/review/questionFilter'
import type { ExceptionSignal } from '@/lib/legal/review/reviewCase'
import { dateCoverage, dateCoverageText, PROFILE_RELEASES } from '@/lib/legal/review/releaseHistory'
import { formatValue } from '@/lib/legal/review/wording'
import { shownQuestions, type DecidedRule, type Worklist } from '@/lib/legal/review/worklist'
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

/** A section's heading with its count; what the section means sits behind an (i), not under the heading. */
function Heading({ title, count, help }: { title: string; count?: number; help?: ReactNode }) {
  return (
    <h4 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
      {title}
      {count !== undefined && <span className="font-normal tabular-nums text-muted-foreground">{count}</span>}
      {help && <InfoTip label={`About ${title.toLowerCase()}`}>{help}</InfoTip>}
    </h4>
  )
}

/**
 * The rules a question decides: what answering it is worth. The count stays in view; the rules' names, and the other
 * instruments some of them sit under, are behind the (i), since a list of titles under every question tripled the
 * column's length.
 */
function Decides({ rules, pack }: { rules: DecidedRule[]; pack: Pack }) {
  if (!rules.length) return null
  const elsewhere = new Set(rules.filter((r) => r.pack !== pack).map((r) => r.pack.title))
  const count = `Decides ${plural(rules.length, 'rule')}`
  return (
    <span className="flex items-center gap-1 text-xs text-muted-foreground" data-testid="question-decides">
      <span>{count}</span>
      <InfoTip label={`${count}: which ones`} bubbleClassName="w-80">
        <span className="block font-medium">
          {count}
          {elsewhere.size > 0 && <>, some under {[...elsewhere].join(' and ')}</>}
        </span>
        <span className="mt-1 block max-h-64 overflow-y-auto">
          {rules.map((r) => (
            <span key={`${releaseKey(r.pack)}:${r.rule}`} className="block">
              {r.title}
            </span>
          ))}
        </span>
      </InfoTip>
    </span>
  )
}

export interface AnswerOptions {
  /** Shown as a question to answer, not a field among others. */
  prominent?: boolean
  /** Called as the reviewer changes the answer, before the review changes. */
  onAnswered?: () => void
  /** What stands at the end of the line under the control, beside any offer: the rules the question decides. */
  aside?: ReactNode
}

/** What the review stood at just before an answer, to say what the answer did. */
interface Before {
  raised: string[]
  settled: number
  questions: number
  follows: number
}

/** Where the row just answered sat on the screen. */
interface Anchor {
  selector: string
  top: number
}

/** The nearest ancestor that scrolls. */
function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let node = el?.parentElement ?? null; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY
    if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) return node
  }
  return null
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
  /** Opens the decision flow the given rules are in; undefined where none is worth drawing. */
  onFlow: (pack: Pack, rules: readonly string[]) => (() => void) | undefined
  onClaim: (pack: Pack, rule: string, claim: Claim | undefined) => void
  /** Reads the case against another release of the same instrument. */
  onMove: (target: Pack) => void
  /** Opens the full record, every rule under its kind of law. */
  onShowAll: () => void
  /** Only the first instrument's questions open; the next opens as the first is finished. */
  oneAtATime?: boolean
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
  onFlow,
  onClaim,
  onMove,
  onShowAll,
  oneAtATime = false,
}: ReviewWorklistProps) {
  const { counts } = list
  const show = (part: WorkFilter) => !filter || filter === part
  const valueOf = (pack: Pack, q: Question) => factsOf(pack).facts.find((f) => f.id === q.fact.id)?.value ?? null
  const settledCount = counts.notTriggered + counts.notApplicable
  // The question answered last, where its release's questions stood then, and what the review came to before it.
  const [kept, setKept] = useState<{
    key: string
    id: string
    order: string[]
    before: Before
    anchor: Anchor | null
  } | null>(null)
  const raisedIds = list.raised.map((r) => `${releaseKey(r.pack)}:${r.finding.rule}`)
  const openOf = new Map(list.open.map((g) => [g.pack, g.questions]))
  const groups = list.packs
    .map((pack) => {
      const key = releaseKey(pack)
      const open = openOf.get(pack) ?? []
      const mine = kept?.key === key && questionOf(pack, kept.id)?.state === 'answered' ? kept : null
      const ids = shownQuestions(
        open.map((w) => w.question.fact.id),
        mine?.order,
        mine?.id,
      )
      return { pack, key, ids, open }
    })
    .filter((g) => g.ids.length > 0)
  // The filter and the folds are the view's alone: the groups above, the counts and the question kept in place are
  // the same whatever is typed or folded.
  const [typed, setTyped] = useState('')
  const query = filterQuery(useDeferredValue(typed))
  /** The instruments the reviewer folded or opened, by instrument id; untouched, the list's own rule holds. */
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  const [allOpen, setAllOpen] = useState(!oneAtATime)
  /** Whether an instrument's questions are folded away. */
  const isFolded = (id: string) => {
    const pick = chosen.get(id)
    if (pick !== undefined) return pick
    // One at a time: the first instrument left stands open, so the next opens as it is finished.
    return !(allOpen || query || groups[0]?.pack.id === id)
  }
  const matchingIds = (g: (typeof groups)[number], q: string) =>
    g.ids.filter((id) => {
      // The question just answered stays where it was, whatever the filter says.
      if (!q || (kept?.key === g.key && kept.id === id)) return true
      const work = g.open.find((w) => w.question.fact.id === id)
      const question = work?.question ?? questionOf(g.pack, id)
      return (
        !!question &&
        matchesQuery(q, questionSearchText(g.pack, question, work?.decides ?? rulesOf(g.pack, question.rules)))
      )
    })
  const shownGroups = groups
    .map((g) => ({ ...g, shown: matchingIds(g, query) }))
    .filter((g) => !query || g.shown.length > 0)
  /** Open questions only: the question just answered, kept in place, is not one to answer. */
  const openShown = (g: { open: { question: Question }[]; shown: string[] }) =>
    g.shown.filter((id) => g.open.some((w) => w.question.fact.id === id)).length
  const shownCount = shownGroups.reduce((n, g) => n + openShown(g), 0)
  const listedCount = groups.reduce((n, g) => n + g.open.length, 0)
  const keptShown = shownGroups.some((g) => g.shown.length > openShown(g))
  const offerFilter = counts.questions > QUESTION_FILTER_FROM || typed !== ''
  const changeFilter = (next: string) => {
    setTyped(next)
    // Typing opens every instrument holding a match, one folded by hand included; each can still be folded while the filter stands.
    const q = filterQuery(next)
    if (!q) return
    const opening = groups.filter((g) => chosen.get(g.pack.id) && matchingIds(g, q).length > 0)
    if (opening.length) setChosen((was) => new Map([...was, ...opening.map((g) => [g.pack.id, false] as const)]))
  }
  const foldable = shownGroups.length > 1
  /** The flow of the first open question that has one, from the instrument standing open on. */
  const flow = [...groups.filter((g) => !isFolded(g.pack.id)), ...groups]
    .flatMap((g) => g.open.map((w) => () => onFlow(g.pack, w.question.rules)))
    .reduce<(() => void) | undefined>((found, open) => found ?? open(), undefined)
  // An answer can add a raised rule above the list or take rows out of it. The row just answered is held where it
  // was on the screen, so the next press never lands on a different question.
  const root = useRef<HTMLDivElement>(null)
  const listId = useId()
  const rowSelector = (key: string, id: string) => `[data-release-key="${key}"] [data-question="${id}"]`
  // Held for the few layout passes an answer takes to settle, then let go: the reviewer scrolls freely after.
  const settling = useRef<{ anchor: Anchor | null; passes: number }>({ anchor: null, passes: 0 })
  const held = kept?.anchor ?? null
  useLayoutEffect(() => {
    if (!held) return
    if (settling.current.anchor !== held) settling.current = { anchor: held, passes: 3 }
    if (settling.current.passes <= 0) return
    settling.current.passes -= 1
    const row = root.current?.querySelector<HTMLElement>(held.selector)
    if (!row) return
    const moved = row.getBoundingClientRect().top - held.top
    if (Math.abs(moved) >= 1) scrollParent(row)?.scrollBy({ top: moved })
  })
  const noteAnswer = (key: string, id: string, ids: string[]) => {
    // Found by the list's id: this runs on the press, never while rendering.
    const row = document.getElementById(listId)?.querySelector<HTMLElement>(rowSelector(key, id))
    setKept({
      key,
      id,
      order: ids,
      before: { raised: raisedIds, settled: settledCount, questions: counts.questions, follows: counts.follows },
      anchor: row ? { selector: rowSelector(key, id), top: row.getBoundingClientRect().top } : null,
    })
  }
  /** What the last answer did, read against the review just before it. */
  const effect = kept && {
    raised: list.raised.filter((r) => !kept.before.raised.includes(`${releaseKey(r.pack)}:${r.finding.rule}`)),
    settled: settledCount - kept.before.settled,
    follows: counts.follows - kept.before.follows,
    // The answered question left the count; any more than that were opened by it.
    opened: counts.questions - (kept.before.questions - 1),
  }
  const done = !counts.raised && !counts.questions && !counts.openRules
  return (
    <div ref={root} id={listId} className="space-y-4" data-testid="review-worklist">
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
            title="Raised for review"
            count={counts.raised}
            help="A raised rule asks for review. It does not say the case fails, and an exception relied on stays a claim."
          />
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
                date={date}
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
                ? `Nothing is raised to check, and no rule waits on an answer${counts.applies ? '. The laws that apply are listed below' : ''}.`
                : 'No rule is raised on the answers given so far.'}
            </p>
          )}
        </section>
      )}

      {show('raised') && list.applies.length > 0 && (
        <section className="space-y-2" aria-label="Laws that apply" data-worklist="applies">
          <Heading
            title="Laws that apply"
            count={counts.applies}
            help="On the answers given, these laws and objectives reach the case. Each asks for nothing on its own: its checks are the rules raised and the questions under it."
          />
          <ul className="divide-y divide-border rounded-md border border-border bg-card text-xs">
            {list.applies.map(({ pack, finding, why }) => (
              <li key={`${releaseKey(pack)}:${finding.rule}`} className="px-2.5 py-1.5" data-applies={finding.rule}>
                <LazyFold title={finding.title} summary={<span className="text-muted-foreground">{pack.title}</span>}>
                  {() => (
                    <div className="space-y-2">
                      <p className="text-muted-foreground">{why}</p>
                      <FindingStatement
                        pack={pack}
                        finding={finding}
                        date={date}
                        signals={signals}
                        onClaim={(claim) => onClaim(pack, finding.rule, claim)}
                      />
                    </div>
                  )}
                </LazyFold>
              </li>
            ))}
          </ul>
        </section>
      )}

      {show('questions') && (
        <section className="space-y-2" aria-label="Questions to answer" data-worklist="questions">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <Heading
              title="Questions to answer"
              count={counts.questions}
              help={`${plural(counts.openRules, 'rule waits', 'rules wait')} on these. Under each instrument, the question that decides the most rules is first. An answer can settle rules or open the next question; the last one given stays in place, with what it did, so it can be taken back. The filter and the folds only narrow what is shown here: the counts stay the whole case's.`}
            />
            {foldable && (
              <span className="inline-flex shrink-0 items-center gap-3" data-testid="question-folds">
                <TextButton
                  tone="muted"
                  disabled={shownGroups.every((g) => isFolded(g.pack.id))}
                  onClick={() => setChosen(new Map([...chosen, ...shownGroups.map((g) => [g.pack.id, true] as const)]))}
                >
                  Collapse all
                </TextButton>
                <TextButton
                  disabled={!shownGroups.some((g) => isFolded(g.pack.id))}
                  onClick={() => {
                    setAllOpen(true)
                    setChosen(new Map())
                  }}
                >
                  Expand all
                </TextButton>
              </span>
            )}
          </div>
          {flow && (
            <Button size="sm" variant="outline" className="w-full" onClick={flow}>
              Answer as a decision flow
            </Button>
          )}
          {offerFilter && (
            <div className="space-y-1">
              <SearchInput
                icon
                value={typed}
                onChange={(e) => changeFilter(e.target.value)}
                onClear={() => setTyped('')}
                placeholder="Filter by question, rule or instrument"
                aria-label="Filter questions"
                data-map-search-input="false"
                data-testid="question-filter"
              />
              {query && shownCount > 0 && (
                <p className="text-xs text-muted-foreground" data-testid="question-filter-count">
                  Showing {shownCount} of {plural(listedCount, 'question')}.
                </p>
              )}
              {query && shownCount === 0 && (
                <p
                  className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground"
                  data-testid="question-filter-none"
                >
                  <span>
                    No {keptShown ? 'other ' : ''}question matches “{typed.trim()}”.
                  </span>
                  <TextButton onClick={() => setTyped('')}>Clear the filter</TextButton>
                </p>
              )}
            </div>
          )}
          {shownGroups.map(({ pack, key, ids, open, shown }) => {
            const isOpen = !isFolded(pack.id)
            const bodyId = `${listId}-${key}`
            return (
              <section
                key={key}
                className="overflow-hidden rounded-md border border-border bg-card"
                aria-label={pack.title}
                data-release-key={key}
              >
                <h5 className={cn('text-xs font-semibold text-foreground', isOpen && 'border-b border-border')}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={bodyId}
                    onClick={() => setChosen(new Map([...chosen, [pack.id, isOpen]]))}
                    className="flex w-full items-start justify-between gap-2 px-2.5 py-2 text-left transition-colors hover:bg-foreground/[0.05] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring touch:min-h-11"
                    data-testid="question-group-toggle"
                  >
                    <span className="min-w-0">{pack.title}</span>
                    <span className="flex shrink-0 items-center gap-1.5 font-normal tabular-nums text-muted-foreground">
                      {open.length ? plural(open.length, 'question') : 'answered'}
                      {query && openShown({ open, shown }) < open.length && <> · {openShown({ open, shown })} shown</>}
                      <ChevronDown
                        className={cn('h-4 w-4 shrink-0 transition-transform', isOpen && 'rotate-180')}
                        aria-hidden="true"
                      />
                    </span>
                  </button>
                </h5>
                <div id={bodyId} className={cn('space-y-2 p-2.5', !isOpen && 'hidden')}>
                  {shown.map((id, i) => {
                    const work = open.find((w) => w.question.fact.id === id)
                    const question = work?.question ?? questionOf(pack, id)
                    if (!question) return null
                    return (
                      <div
                        key={id}
                        className={cn('space-y-1', i > 0 && 'border-t border-border pt-2')}
                        data-question={id}
                      >
                        {answer(pack, question, valueOf(pack, question), {
                          prominent: true,
                          onAnswered: () => noteAnswer(key, id, ids),
                          aside: work ? <Decides rules={work.decides} pack={pack} /> : undefined,
                        })}
                        {work ? null : (
                          <p
                            className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground"
                            data-testid="question-answered"
                          >
                            <span className="font-medium text-foreground">Answered</span>
                            {effect && effect.settled > 0 && <span>· settled {plural(effect.settled, 'rule')}</span>}
                            {effect && effect.follows > 0 && (
                              <span>· also answered {plural(effect.follows, 'other question')}</span>
                            )}
                            {effect && effect.opened > 0 && <span>· opened {plural(effect.opened, 'question')}</span>}
                            {effect?.raised.map(({ pack: raisedPack, finding }) => (
                              <span
                                key={`${releaseKey(raisedPack)}:${finding.rule}`}
                                className="inline-flex items-center gap-1"
                              >
                                ·{' '}
                                <Badge tone="warning" size="sm">
                                  Raised
                                </Badge>
                                <TextButton
                                  onClick={() =>
                                    root.current
                                      ?.querySelector(`[data-raised="${finding.rule}"]`)
                                      ?.scrollIntoView({ block: 'center', behavior: 'smooth' })
                                  }
                                >
                                  {finding.title}
                                </TextButton>
                              </span>
                            ))}
                          </p>
                        )}
                      </div>
                    )
                  })}
                </div>
              </section>
            )
          })}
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
                    <span className="font-medium">{askedAs(pack.id, q.fact)}</span>{' '}
                    {formatValue(q.fact, valueOf(pack, q))}
                    <span className="block text-muted-foreground">
                      {facts.facts.find((f) => f.id === q.fact.id)?.evidence}
                    </span>
                  </p>
                )),
              )}
            </div>
          )}
          {counts.follows > 0 && (
            <LazyFold
              title={`Settled by your other answers (${counts.follows})`}
              summary="Not asked again; open to see why"
            >
              {() => (
                <div className="space-y-3" data-testid="followed-questions">
                  {list.follows.map(({ pack, questions }) => (
                    <div key={releaseKey(pack)} className="space-y-2">
                      <p className="text-2xs font-medium text-muted-foreground">{pack.title}</p>
                      {questions.map((q) => answer(pack, q, valueOf(pack, q)))}
                    </div>
                  ))}
                </div>
              )}
            </LazyFold>
          )}
          {counts.answered > 0 && (
            <LazyFold title={`Answers given (${counts.answered})`} summary="Open to change one">
              {() => (
                <div className="space-y-3">
                  {list.answered.map(({ pack, questions }) => (
                    <div key={releaseKey(pack)} className="space-y-2">
                      <p className="text-2xs font-medium text-muted-foreground">{pack.title}</p>
                      {questions
                        .filter((q) => !(kept?.key === releaseKey(pack) && kept.id === q.fact.id))
                        .map((q) => answer(pack, q, valueOf(pack, q)))}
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
          <Heading
            title="Not assessed on this date"
            count={counts.notAssessed}
            help="No release in use holds the date, or the part a rule rests on has been repealed or withdrawn. Where another release does, the case can be read on it; where none does, the rules stay unassessed until the law as it stood then is stored."
          />
          <InlineAlert tone="warning">
            <span data-testid="review-date-gaps">
              {plural(counts.notAssessed, 'rule')} not assessed on {date}, which is not the same as not applying.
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
                    {gap.side === 'ended' ? (
                      dateGapText(gap)
                    ) : (
                      <>
                        Release {gap.pack.version} covers{' '}
                        {window.from === window.through ? window.from : `${window.from} to ${window.through}`}.{' '}
                        {dateCoverageText(coverage, date)}
                      </>
                    )}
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
            title="Settled"
            count={settledCount}
            help={`${plural(counts.notTriggered, 'rule')} not triggered and ${counts.notApplicable} not applying, on the answers given.`}
          />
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

      <p className="border-t border-border pt-2">
        <TextButton onClick={onShowAll}>All {plural(counts.rules, 'rule')}, by law</TextButton>
      </p>
    </div>
  )
}
