/**
 * What a landscape review says that a block's exception claim may cite: where a reading aid asks a
 * claim for an order's consistency (`readingAids.ts`, an `evidence` aid) and a landscape review of
 * that order holds its measured or entered figure, the figure and the finding of each rule that reads
 * it are offered for the aid's row. Evidence only, as `groundSignals` is: offered once the reviewer has
 * chosen that exception, added on their click, and never a sign that the block's plan is consistent
 * with the order. The landscape review's own answers are never copied into the block's case.
 *
 * DOM- and network-free.
 */
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import type { Pack, Rule } from '../../../../packages/legal-rules/src/contract'
import { aidSource, evidenceAids } from '../readingAids'
import { caseInputs, type Measurement } from './measurements'
import type { ExceptionSignal, ReviewCase } from './reviewCase'
import { STATUS_WORDS } from './wording'

export interface LandscapeReview {
  /** What the review is called where it is kept: a case's name, the planner's landscape review. */
  name: string
  review: ReviewCase
  /** The releases the review uses, from the library. */
  packs: readonly Pack[]
  /** Figures a tool measured for it, as its own review takes them. */
  measurements?: Measurement[]
  /** The calculations that tool runs (`caseInputs`' `measures`). */
  measures?: readonly string[]
  /** Where an answer was entered, as the tool's review records it. */
  enteredIn?: string
}

const bare = (url: string) => url.replace(/#.*$/, '')
/** Whether a rule tests a fact, in its scope or its condition. */
const reads = (rule: Rule, fact: string) =>
  [...(rule.scope ?? []), ...(rule.when ?? [])].some((all) => all.some((t) => 'fact' in t && t.fact === fact))

const number = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 })

/** The signals a landscape review gives a block claim on the block review's date. */
export function landscapeSignals(landscape: LandscapeReview | undefined, date: string): ExceptionSignal[] {
  if (!landscape) return []
  const aids = evidenceAids(date)
  if (!aids.length) return []
  let releases: ReturnType<typeof assess>['releases']
  try {
    releases = assess(
      landscape.review.date,
      [...landscape.packs],
      caseInputs(landscape.packs, landscape.review, landscape.measurements ?? [], {
        measures: landscape.measures,
        ...(landscape.enteredIn ? { enteredIn: landscape.enteredIn } : {}),
      }),
    ).releases
  } catch {
    return []
  }
  return aids.flatMap((aid) => {
    const url = bare(aidSource(aid).url)
    return releases
      .filter((r) => r.pack.sources.some((s) => bare(s.url) === url))
      .flatMap((r) => {
        const bound = new Set((r.pack.spatialBindings ?? []).map((b) => b.fact))
        const figures = r.facts.facts.filter((f) => bound.has(f.id) && typeof f.value === 'number')
        if (!figures.length) return []
        const lines = figures.map((f) => {
          const fact = r.pack.facts.find((x) => x.id === f.id)
          const unit = fact?.unit ? ` ${fact.unit}` : ''
          const findings = r.findings
            .filter((x) => reads(r.pack.rules.find((rule) => rule.id === x.rule)!, f.id))
            .map((x) => `“${x.title}”: ${STATUS_WORDS[x.status].toLowerCase()}`)
          return (
            `${fact?.label ?? f.id}: ${number.format(f.value as number)}${unit}` +
            (f.evidence ? ` (${f.evidence})` : '') +
            (findings.length ? `; ${findings.join('; ')}` : '')
          )
        })
        return [
          {
            pack: aid.on.instrument,
            rule: aid.on.rule,
            exception: aid.on.exception,
            evidenceOnly: true,
            row: aid.label,
            record: `${landscape.name}, ${landscape.review.date}`,
            date: landscape.review.date,
            text: `${landscape.name} reviews the ${r.pack.title} on ${landscape.review.date}. ${lines.join('. ')}.`,
          },
        ]
      })
  })
}
