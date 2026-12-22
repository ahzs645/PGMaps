/**
 * Which questions a review still needs, read from the evaluator's own trace, so the form shows
 * what the answers so far have unlocked rather than every fact of every rule.
 *
 * A rule that is settled (out of scope, not triggered, needing review, outside its dates) asks
 * nothing more. A rule waiting on evidence asks only for the unknown facts of the stage it is
 * stuck at, in the alternatives that are still open, and of each alternative only its first
 * unknown: scope before trigger, so a trigger's questions appear once the rule is known to apply. A raised rule
 * asks only what an exception claimed on it waits on. Facts already answered stay listed so they
 * can be changed. Facts a measurement fills are never asked.
 *
 * DOM- and network-free.
 */
import type { assess } from '../../../../packages/legal-rules/engine/evaluate'
import type { Fact, FactSet, Pack } from '../../../../packages/legal-rules/src/contract'
import type { Assumption } from '../../../../packages/legal-rules/src/currentChecks'
import {
  dateStanding,
  endedParts,
  releaseAssumption,
  releaseWindow,
} from '../../../../packages/legal-rules/src/releaseWindow'
import { appliesNotice } from './ruleRoles'

export type Finding = ReturnType<typeof assess>['releases'][number]['findings'][number]
type Stage = { result: boolean | null; trace: { fact: string; result: boolean | null }[][] }

export interface Question {
  fact: Fact
  /**
   * `answered`: the reviewer gave a value; `open`: a rule waits on it; `measured`: filled by the tool's own
   * calculation; `follows`: another answer settles it (`followOns.ts`).
   */
  state: 'answered' | 'open' | 'measured' | 'follows'
  /** The rules waiting on it (open) or reading it (answered). */
  rules: string[]
}

function waitingOn(stage: Stage | undefined, reach: (fact: string) => number): string[] {
  if (!stage || stage.result !== null) return []
  return (
    stage.trace
      .filter((group) => !group.some((t) => t.result === false))
      // A group holds only if every check holds, so one unknown is worth asking at a time: a "no" ends the
      // group and its other questions are never needed. The one most rules read goes first (a stream's class
      // before each class's own table), then the rule's own order.
      .flatMap((group) => {
        const unknown = group.filter((t) => t.result === null).map((t) => t.fact)
        const first = unknown.reduce<string | undefined>(
          (best, id) => (best === undefined || reach(id) > reach(best) ? id : best),
          undefined,
        )
        return first === undefined ? [] : [first]
      })
  )
}

/** How many of a pack's rules read each fact, so the question asked first is the one that settles the most. */
export function ruleReach(pack: Pack): (fact: string) => number {
  const reach = new Map<string, number>()
  for (const r of pack.rules)
    for (const id of new Set([...(r.scope ?? []), ...r.when].flat().map((c) => c.fact)))
      reach.set(id, (reach.get(id) ?? 0) + 1)
  return (fact) => reach.get(fact) ?? 0
}

/** The facts each finding still waits on. Empty for a settled rule. */
export function openFacts(finding: Finding, reach: (fact: string) => number = () => 0): string[] {
  // A claimed exception whose own conditions wait on an answer asks for it.
  if (finding.status === 'review_required')
    return 'exception' in finding && finding.exception?.condition ? waitingOn(finding.exception.condition, reach) : []
  if (finding.status !== 'missing_evidence') return []
  const scope = 'scope' in finding ? (finding.scope as Stage) : undefined
  if (scope && scope.result === null) return waitingOn(scope, reach)
  return waitingOn('condition' in finding ? (finding.condition as Stage) : undefined, reach)
}

export function questions(
  pack: Pack,
  facts: FactSet,
  findings: Finding[],
  measured: ReadonlySet<string>,
  /** The facts of `facts` another answer settles, which the reviewer did not give. */
  followed: ReadonlySet<string> = new Set(),
): Question[] {
  const reach = ruleReach(pack)
  const open = new Map<string, string[]>()
  for (const finding of findings)
    for (const id of new Set(openFacts(finding, reach))) open.set(id, [...(open.get(id) ?? []), finding.rule])
  const readers = (id: string) =>
    pack.rules
      .filter((r) =>
        [...(r.scope ?? []), ...r.when, ...(r.exceptions ?? []).flatMap((x) => x.when ?? [])].some((group) =>
          group.some((c) => c.fact === id),
        ),
      )
      .map((r) => r.id)
  const rows: Question[] = []
  for (const fact of pack.facts) {
    const answered = facts.facts.some((f) => f.id === fact.id && f.value !== null)
    if (measured.has(fact.id)) rows.push({ fact, state: 'measured', rules: readers(fact.id) })
    else if (open.has(fact.id)) rows.push({ fact, state: 'open', rules: open.get(fact.id)! })
    else if (answered)
      rows.push({ fact, state: followed.has(fact.id) ? 'follows' : 'answered', rules: readers(fact.id) })
  }
  // The questions that unlock the most rules first (applicability, holder, region), then pack order.
  const order = new Map(pack.facts.map((f, i) => [f.id, i]))
  return rows.sort(
    (a, b) =>
      Number(b.state === 'open') - Number(a.state === 'open') ||
      b.rules.length - a.rules.length ||
      order.get(a.fact.id)! - order.get(b.fact.id)!,
  )
}

/**
 * How many rules a review has in each state, for a one-line summary. A rule outside its release's
 * dates was not assessed at all: it is counted apart, never as not applying.
 */
/**
 * A release's findings by standing. With the release's `instrument`, a raised rule that is only a
 * notice that a law applies (`ruleRoles.ts`) is counted in `applies`, never in `review`; without
 * it, every raised rule is in `review`.
 */
export function findingCounts(findings: Finding[], instrument?: string) {
  const counts = { review: 0, applies: 0, exception: 0, open: 0, clear: 0, notApplicable: 0, outsideDates: 0 }
  for (const f of findings) {
    if (f.status === 'review_required') {
      if (instrument && appliesNotice(instrument, f.rule)) counts.applies++
      else counts.review++
      if ('exception' in f && f.exception) counts.exception++
    } else if (f.status === 'missing_evidence') counts.open++
    else if (f.status === 'condition_not_triggered') counts.clear++
    else if (f.status === 'outside_source_window') counts.outsideDates++
    else counts.notApplicable++
  }
  return counts
}

/** A release whose dates do not cover the review's legal assessment date, and how many rules it left unassessed. */
export interface DateGap {
  pack: Pack
  date: string
  /** `before`: earlier than the release's first day; `after`: later than its last; `ended`: only the rules on a part repealed or withdrawn by then. */
  side: 'before' | 'after' | 'ended'
  rules: number
}

/** The releases of an evaluated review whose dates do not cover its date, in release order. */
export function dateGaps(date: string, releases: { pack: Pack; findings: { status: string }[] }[]): DateGap[] {
  return releases.flatMap(({ pack, findings }) => {
    const standing = dateStanding(pack, date)
    const side = endedParts(pack, date).length ? ('ended' as const) : standing
    return side === 'before' || side === 'after' || side === 'ended'
      ? [
          {
            pack,
            date,
            side,
            rules: findings.filter((f) => f.status === 'outside_source_window').length,
          },
        ]
      : []
  })
}

/** The parts of a release repealed or withdrawn by a date, and the rules that stopped with them. */
const endedText = (pack: Pack, date: string, rules: number) =>
  `${pack.title} ${pack.version}: ${endedParts(pack, date)
    .map((e) => `${e.law}, ${e.part}, repealed or withdrawn ${e.on}`)
    .join(
      '; ',
    )}. The ${rules} rule${rules === 1 ? '' : 's'} resting on it ${rules === 1 ? 'was' : 'were'} not assessed; the release's other rules were.`

/**
 * The plain statement of a date gap: the release's own window, that its rules were not assessed, and
 * that this is never "does not apply". A date before the window is the law as it stood then, which
 * the release does not hold; a date after it is past what its stored text was checked to.
 */
export function dateGapText(gap: DateGap) {
  const { pack, date, side, rules } = gap
  if (side === 'ended') return endedText(pack, date, rules)
  const covered = releaseWindow(pack)
  const window = covered.from === covered.through ? `only ${covered.from}` : `${covered.from} to ${covered.through}`
  const why =
    side === 'before'
      ? `A review at an earlier date needs the law as it stood then (its consolidation and orders on that date), which this release does not hold.`
      : `Its stored text was checked to ${covered.through}; choose a release that covers the date, or a date this one covers.`
  return `${pack.title} ${pack.version} covers ${window}. The legal assessment date ${date} is ${side} that, so none of its ${rules} rule${rules === 1 ? ' was' : 's were'} assessed: they are not shown as applying or not applying. ${why}`
}

/** A release a review reads past its last check, on the assumption that the law has not changed since. */
export interface LawAssumption extends Assumption {
  pack: Pack
}

/** The releases a review on `date` assesses only by assumption, in release order. */
export const lawAssumptions = (date: string, packs: readonly Pack[]): LawAssumption[] =>
  packs.flatMap((pack) => {
    const assumption = dateStanding(pack, date) === 'assumed' ? releaseAssumption(pack) : null
    return assumption ? [{ pack, ...assumption }] : []
  })

/**
 * The assumption in one line, for the review and every file it writes: the day most of the releases
 * were last checked, then each release checked on another day by name.
 */
export function assumptionLine(list: readonly LawAssumption[]): string {
  if (!list.length) return ''
  const on = (day: string) => list.filter((a) => a.since === day)
  const [main] = [...new Set(list.map((a) => a.since))].sort((a, b) => on(b).length - on(a).length || (a < b ? 1 : -1))
  const shared = on(main).length > 1
  const named = list.filter((a) => !shared || a.since !== main).map((a) => `${a.pack.title}, ${a.since}`)
  const reworded = list.filter((a) => a.changed.length).map((a) => a.pack.title)
  return `Assumes the law has not changed since it was last checked: ${[...(shared ? [main] : []), ...named].join('; ')}.${
    reworded.length ? ` Wording has changed since in ${reworded.join('; ')}: its rules use the earlier wording.` : ''
  }`
}

/** What is assumed about one release, and what a later check found reworded. */
export const assumptionText = ({ pack, since, changed }: LawAssumption) =>
  `${pack.title} ${pack.version}: last checked ${since}, assumed unchanged since.${
    changed.length ? ` A later check found changes, and its rules use the earlier wording: ${changed.join(' ')}` : ''
  }`
