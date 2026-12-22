/**
 * A review as a list of what is left to do: the rules raised, the questions still open with the
 * rules each one decides, what the tool measured, the rules not assessed on the review's date, and
 * what is settled. Every part is read from the evaluator's own findings and the questions drawn
 * from its trace (`questions.ts`); nothing here decides a rule.
 *
 * A question two instruments ask (`linkedFacts.ts`) is listed once, under the release that asks
 * it, and counts the rules of every release waiting on it.
 *
 * DOM- and network-free.
 */
import { linkedFactGroups, releaseKey, type FactSet, type Pack } from '../../../../packages/legal-rules/src/contract'
import { sharedQuestion, type SharedQuestion } from './linkedFacts'
import { dateGaps, findingCounts, type DateGap, type Finding, type Question } from './questions'
import type { ReviewCase } from './reviewCase'
import { appliesNotice } from './ruleRoles'

export { splitQuestion } from './questionWording'

/** One release as the evaluator reports it. */
export interface ReleaseReport {
  pack: Pack
  facts: FactSet
  findings: Finding[]
}

/** How the questions of the releases used together point at each other. */
export interface ReviewLinks {
  /** How a question shows where another release asks the same; null when it is linked to none, or measured. */
  linked: (pack: Pack, question: Question) => SharedQuestion | null
  /** Whether a rule waits on the question here: open, and not asked or settled under another release. */
  waiting: (pack: Pack, question: Question) => boolean
}

/** `asked` is each release's questions by `releaseKey`. */
export function reviewLinks(
  review: ReviewCase,
  packs: Pack[],
  asked: ReadonlyMap<string, readonly Question[]>,
): ReviewLinks {
  const listed = (pack: Pack, id: string) =>
    !!asked.get(releaseKey(pack))?.some((q) => q.fact.id === id && q.state !== 'measured')
  const linked = (pack: Pack, q: Question) =>
    q.state === 'measured' ? null : sharedQuestion(review, packs, pack, q.fact.id, listed)
  return {
    linked,
    waiting: (pack, q) => {
      const kind = q.state === 'open' ? linked(pack, q)?.kind : undefined
      return q.state === 'open' && kind !== 'elsewhere' && kind !== 'differs'
    },
  }
}

/** A rule a question decides, with the release it belongs to. */
export interface DecidedRule {
  pack: Pack
  rule: string
  title: string
  provision: string
}

/** A question to answer now, and the rules waiting on it. */
export interface WorkQuestion {
  pack: Pack
  question: Question
  decides: DecidedRule[]
}

export interface Worklist {
  counts: {
    /** Rules raised for review, and how many of them rely on a claimed exception. */
    raised: number
    exception: number
    /** Raised rules that only say a law or objective reaches the case (`ruleRoles.ts`): listed, never counted as raised. */
    applies: number
    /** Rules waiting on an answer, and the questions that would settle them. */
    openRules: number
    questions: number
    /** Questions holding an answer the reviewer gave. */
    answered: number
    /** Questions another answer settles (`followOns.ts`): never asked, always counted. */
    follows: number
    notTriggered: number
    notApplicable: number
    /** Rules of releases that do not cover the date: not assessed, never "do not apply". */
    notAssessed: number
    rules: number
  }
  /** The releases reviewed, in review order. */
  packs: Pack[]
  raised: { pack: Pack; finding: Finding }[]
  /** The laws and objectives the answers bring in: raised rules that are notices, each with why. */
  applies: { pack: Pack; finding: Finding; why: string }[]
  /** The open questions by release, in review order; within a release, the one deciding most rules first. */
  open: { pack: Pack; questions: WorkQuestion[] }[]
  /** Facts the tool measured, shown and never asked. */
  measured: { pack: Pack; facts: FactSet; questions: Question[] }[]
  /** Questions holding an answer, listed under the release that asks them. */
  answered: { pack: Pack; questions: Question[] }[]
  /** Questions another answer settles, under the release that would ask them. */
  follows: { pack: Pack; questions: Question[] }[]
  /** Releases that do not cover the date, each with the rules it left unassessed. */
  notAssessed: { gap: DateGap; findings: Finding[] }[]
  /** Rules not triggered or not applying on the answers given. */
  settled: { pack: Pack; findings: Finding[] }[]
}

const ruleOf = (pack: Pack, id: string): DecidedRule => {
  const rule = pack.rules.find((r) => r.id === id)
  return { pack, rule: id, title: rule?.title ?? id, provision: rule?.provision ?? '' }
}

export function worklist(
  review: ReviewCase,
  releases: readonly ReleaseReport[],
  asked: ReadonlyMap<string, readonly Question[]>,
  /**
   * The instruments in the order the list shows them: the scope's, which puts first the instrument
   * whose answers decide the most (land status, for a block). Absent, the releases' own order. Which
   * release asks a shared question is unchanged by it.
   */
  order: readonly string[] = [],
): Worklist {
  const packs = releases.map((r) => r.pack)
  const rank = (pack: Pack) => {
    const at = order.indexOf(pack.id)
    return at < 0 ? order.length + packs.indexOf(pack) : at
  }
  const listed = [...releases].sort((a, b) => rank(a.pack) - rank(b.pack))
  const { linked, waiting } = reviewLinks(review, packs, asked)
  const groups = linkedFactGroups(packs)
  /** The rules waiting on a question: its own release's, then those of the releases asking the same. */
  const decides = (pack: Pack, q: Question): DecidedRule[] => {
    const own = q.state === 'open' ? q.rules.map((id) => ruleOf(pack, id)) : []
    const group = groups.find((g) => g.some((m) => m.pack === pack && m.fact.id === q.fact.id))
    const others = (group ?? [])
      .filter((m) => m.pack !== pack)
      .flatMap((m) => {
        const theirs = asked.get(releaseKey(m.pack))?.find((x) => x.fact.id === m.fact.id && x.state === 'open')
        return (theirs?.rules ?? []).map((id) => ruleOf(m.pack, id))
      })
    return [...own, ...others]
  }
  const list: Worklist = {
    counts: {
      raised: 0,
      exception: 0,
      applies: 0,
      openRules: 0,
      questions: 0,
      answered: 0,
      follows: 0,
      notTriggered: 0,
      notApplicable: 0,
      notAssessed: 0,
      rules: 0,
    },
    packs: listed.map((r) => r.pack),
    raised: [],
    applies: [],
    open: [],
    measured: [],
    answered: [],
    follows: [],
    notAssessed: [],
    settled: [],
  }
  const gaps = dateGaps(review.date, [...releases])
  for (const { pack, facts, findings } of listed) {
    const counts = findingCounts(findings, pack.id)
    list.counts.raised += counts.review
    list.counts.applies += counts.applies
    list.counts.exception += counts.exception
    list.counts.openRules += counts.open
    list.counts.notTriggered += counts.clear
    list.counts.notApplicable += counts.notApplicable
    list.counts.notAssessed += counts.outsideDates
    list.counts.rules += findings.length
    for (const finding of findings) {
      if (finding.status !== 'review_required') continue
      const notice = appliesNotice(pack.id, finding.rule)
      if (notice) list.applies.push({ pack, finding, why: notice.why })
      else list.raised.push({ pack, finding })
    }
    const own = asked.get(releaseKey(pack)) ?? []
    // Releases holding different answers to one question: the choice is offered where it is asked.
    const toAnswer = own.filter((q) => waiting(pack, q) || linked(pack, q)?.kind === 'conflict')
    if (toAnswer.length)
      list.open.push({
        pack,
        questions: toAnswer
          .map((question) => ({ pack, question, decides: decides(pack, question) }))
          // A stable sort: the questions keep their own order among equals.
          .sort((a, b) => b.decides.length - a.decides.length),
      })
    const measured = own.filter((q) => q.state === 'measured')
    if (measured.length) list.measured.push({ pack, facts, questions: measured })
    const answered = own.filter((q) => {
      if (q.state !== 'answered') return false
      const kind = linked(pack, q)?.kind
      return kind !== 'elsewhere' && kind !== 'differs' && kind !== 'conflict'
    })
    if (answered.length) list.answered.push({ pack, questions: answered })
    const follows = own.filter((q) => q.state === 'follows')
    if (follows.length) list.follows.push({ pack, questions: follows })
    const gap = gaps.find((g) => g.pack === pack)
    if (gap) list.notAssessed.push({ gap, findings: findings.filter((f) => f.status === 'outside_source_window') })
    const settled = findings.filter((f) => f.status === 'condition_not_triggered' || f.status === 'outside_scope')
    if (settled.length) list.settled.push({ pack, findings: settled })
  }
  list.counts.questions = list.open.reduce((n, g) => n + g.questions.length, 0)
  list.counts.answered = list.answered.reduce((n, g) => n + g.questions.length, 0)
  list.counts.follows = list.follows.reduce((n, g) => n + g.questions.length, 0)
  return list
}

/**
 * The questions shown under one release: the open ones in the worklist's order, with the question
 * answered last kept where it was, so a slip is put right in place and the reviewer sees what the
 * answer did. A question that answer opened goes directly below it. Earlier answers leave the list
 * for *Answers given*: kept, they made a finished review longer than an untouched one.
 */
export function shownQuestions(
  open: readonly string[],
  /** The order shown when the reviewer last answered under this release; absent for any other release. */
  kept: readonly string[] | undefined,
  /** The question last answered, while it still holds its answer. */
  last: string | undefined,
): string[] {
  if (!kept || !last) return [...open]
  const shown = kept.filter((id) => open.includes(id) || id === last)
  const added = open.filter((id) => !shown.includes(id))
  const at = shown.indexOf(last)
  return at < 0 ? [...shown, ...added] : [...shown.slice(0, at + 1), ...added, ...shown.slice(at + 1)]
}
