/**
 * Which release of an instrument a review uses on its date. The forestry profile lists each
 * instrument's releases (`blockReleases`, `crossingReleases`, `releases`): the first one listed is
 * its current release, and any after it are the same instrument's releases for earlier dates, each
 * covering the window its stored texts were in force (`coverage`). A profile listing one release
 * per instrument, as every profile before these did, reads the same way.
 *
 * The review's date picks the release whose window holds it. A date no listed release covers keeps
 * the current one, whose rules are then not assessed (`dateGaps`): a date is never moved to a
 * release whose texts were not in force on it.
 * DOM- and network-free.
 */
import {
  accepts,
  releaseKey,
  type Claim,
  type FactSet,
  type Pack,
  type Rule,
  type RuleException,
} from '../../../../packages/legal-rules/src/contract'
import { dateStanding, releaseAssumption, releaseWindow } from '../../../../packages/legal-rules/src/releaseWindow'
import profile from '../../../../packages/legal-rules/forestry-profile.json'
import type { ReviewCase } from './reviewCase'
import { answerCarries, askedAlike } from './answerEquivalence'
import { chooseRelease, instrumentOf } from './caseEdits'

/** One instrument's releases as the profile lists them, its current release first. */
export interface ReleaseLine {
  instrument: string
  keys: string[]
}

/** Groups a profile list by instrument, keeping the order the profile gives. */
export function releaseLines(entries: readonly string[]): ReleaseLine[] {
  const lines: ReleaseLine[] = []
  for (const key of entries) {
    const instrument = instrumentOf(key)
    const line = lines.find((l) => l.instrument === instrument)
    if (line) {
      if (!line.keys.includes(key)) line.keys.push(key)
    } else lines.push({ instrument, keys: [key] })
  }
  return lines
}

/**
 * Every release the forestry profile lists, in every review scope: `releases` (the landscape) and
 * every list named `…Releases` (`blockReleases`, `crossingReleases`, `viewReleases`,
 * `roadReleases`). A list added to the profile for a new scope is read here without a change.
 */
export const PROFILE_RELEASES: readonly string[] = profileLists(profile as unknown as Record<string, unknown>).flat()

/** The profile's release lists, in the order the profile gives them. */
export function profileLists(p: Record<string, unknown>): string[][] {
  return Object.entries(p)
    .filter(([key, value]) => (key === 'releases' || key.endsWith('Releases')) && Array.isArray(value))
    .map(([, value]) => (value as unknown[]).filter((v): v is string => typeof v === 'string'))
}

/** The current release of each instrument: what a new case starts with, one per instrument. */
export const currentReleases = (entries: readonly string[]) => releaseLines(entries).map((l) => l.keys[0])

/**
 * Whether a release assesses `date`: inside its window, extended by the current-law checks, or after
 * it on the assumption that the law has not changed since (`dateStanding`).
 */
export const covers = (pack: Pick<Pack, 'id' | 'version' | 'coverage' | 'historical'>, date: string) => {
  const standing = dateStanding(pack, date)
  return standing === 'checked' || standing === 'assumed'
}

/**
 * The release of `line` whose window holds `date`; else its current release, which then reports
 * the date as outside its window. A listed release missing from the library is passed over.
 */
export function releaseOn(date: string, line: ReleaseLine, library: readonly Pack[]): string {
  const holding = line.keys.find((key) => {
    const pack = library.find((p) => releaseKey(p) === key)
    return !!pack && covers(pack, date)
  })
  return holding ?? line.keys[0]
}

/** The releases a case on `date` uses: one per instrument the profile lists. */
export const releasesOn = (date: string, entries: readonly string[], library: readonly Pack[]) =>
  releaseLines(entries).map((line) => releaseOn(date, line, library))

/**
 * Releases of one instrument whose windows overlap: a date would hold two of them. The profile
 * must list none (`releaseHistory.test.ts`).
 */
export function overlappingWindows(entries: readonly string[], library: readonly Pack[]): string[] {
  const out: string[] = []
  for (const line of releaseLines(entries)) {
    const packs = line.keys.flatMap((k) => library.filter((p) => releaseKey(p) === k))
    for (const [i, a] of packs.entries())
      for (const b of packs.slice(i + 1))
        if (releaseWindow(a).from <= releaseWindow(b).through && releaseWindow(b).from <= releaseWindow(a).through)
          out.push(`${releaseKey(a)} and ${releaseKey(b)}`)
  }
  return out
}

/** A reused id does not establish that an exception still makes the same claim about the same rule. */
function sameClaim(from: Pack, to: Pack, claim: Claim): boolean {
  const wasRule = from.rules.find((r) => r.id === claim.rule)
  const nowRule = to.rules.find((r) => r.id === claim.rule)
  const was = wasRule?.exceptions?.find((e) => e.id === claim.exception)
  const now = nowRule?.exceptions?.find((e) => e.id === claim.exception)
  if (!wasRule || !nowRule || !was || !now) return false
  const ruleTerms = (r: Rule) => [r.source, r.provision, r.scope ?? null, r.when]
  const exceptionTerms = (e: RuleException) => [
    e.label,
    e.source,
    e.provision,
    e.kind,
    e.decidedBy ?? null,
    e.when ?? null,
    e.evidence ?? null,
  ]
  if (
    JSON.stringify(ruleTerms(wasRule)) !== JSON.stringify(ruleTerms(nowRule)) ||
    JSON.stringify(exceptionTerms(was)) !== JSON.stringify(exceptionTerms(now))
  )
    return false
  // The expressions can be identical while a question's wording or a named threshold changed.
  const predicates = [...(wasRule.scope ?? []), ...wasRule.when, ...(was.when ?? [])].flat()
  for (const predicate of predicates) {
    const oldFact = from.facts.find((f) => f.id === predicate.fact)
    const newFact = to.facts.find((f) => f.id === predicate.fact)
    if (!oldFact || !newFact || !askedAlike(from, to, predicate.fact)) return false
    if (typeof predicate.value === 'object' && !Array.isArray(predicate.value)) {
      const id = predicate.value.parameter
      const oldParameter = from.parameters.find((p) => p.id === id)
      const newParameter = to.parameters.find((p) => p.id === id)
      if (
        !oldParameter ||
        !newParameter ||
        oldParameter.value !== newParameter.value ||
        oldParameter.unit !== newParameter.unit
      )
        return false
    }
  }
  return true
}

/** A human check belongs only to the facts and release actually reviewed. */
function withoutCheck(c: Claim) {
  if (!c.reviewedFor) return c
  const copy = { ...c }
  delete copy.reviewedFor
  return copy
}

/**
 * The answers given under `from` that `to` asks the same way, added to `to`'s own fact set where it
 * holds no answer yet; claims follow only when the rule, exception and questions keep the same terms.
 * Nothing is moved
 * out of `from`'s set, so going back to its date finds the answers where they were.
 */
export function carryAnswers(review: ReviewCase, from: Pack, to: Pack): ReviewCase {
  const source = review.sets[releaseKey(from)]
  if (!source) return review
  const target: FactSet = review.sets[releaseKey(to)] ?? {
    format: 'pgmaps-legal-facts/v1',
    pack: to.id,
    version: to.version,
    source: source.source,
    facts: [],
  }
  const held = new Set(target.facts.map((f) => f.id))
  const facts = [...target.facts]
  for (const answer of source.facts) {
    const was = from.facts.find((f) => f.id === answer.id)
    const now = to.facts.find((f) => f.id === answer.id)
    if (held.has(answer.id) || !was || !now || !answerCarries(from, to, answer.id, answer.value)) continue
    if (answer.value !== null && !accepts(now, answer.value)) continue
    facts.push(answer)
  }
  const claimed = new Set((target.claims ?? []).map((c) => c.rule))
  const claims = [
    ...(target.claims ?? []).map((c) => (facts.length === target.facts.length ? c : withoutCheck(c))),
    ...(source.claims ?? []).filter((c) => !claimed.has(c.rule) && sameClaim(from, to, c)).map(withoutCheck),
  ]
  const next: FactSet = { ...target, facts }
  if (claims.length) next.claims = claims
  else delete next.claims
  return { ...review, sets: { ...review.sets, [releaseKey(to)]: next } }
}

/**
 * Sets a case's date and, for each instrument the profile lists, moves the case to the release
 * whose window holds the new date, carrying the answers across (`carryAnswers`). A release the
 * reviewer chose that the profile does not list, or one that already covers the date, is kept.
 */
export function changeReviewDate(
  review: ReviewCase,
  date: string,
  entries: readonly string[],
  library: readonly Pack[],
): ReviewCase {
  let next: ReviewCase = { ...review, date }
  const byKey = (key: string) => library.find((p) => releaseKey(p) === key)
  for (const line of releaseLines(entries)) {
    const chosen = review.selected.find((k) => instrumentOf(k) === line.instrument)
    if (!chosen || !line.keys.includes(chosen)) continue
    const current = byKey(chosen)
    if (current && covers(current, date)) continue
    const target = byKey(releaseOn(date, line, library))
    if (!target || releaseKey(target) === chosen) continue
    next = chooseRelease(next, line.instrument, target)
    if (current) next = carryAnswers(next, current, target)
  }
  return next
}

/** How an instrument's listed releases stand against a review's date. */
export type DateCoverage =
  /** The release in use holds the date. */
  | { kind: 'covered'; pack: Pack }
  /** Another listed release holds the date: the case can be moved to it. */
  | { kind: 'other'; holds: Pack }
  /** The date is before the first day any listed release covers. */
  | { kind: 'before'; earliest: string }
  /** The date is after the last day any listed release covers. */
  | { kind: 'after'; latest: string }
  /** The date falls between two releases' windows, in neither. */
  | { kind: 'between'; after: string; before: string }
  /** No release of the instrument is in use, or none is in the library. */
  | { kind: 'unused' }

/**
 * Whether the release a case uses for `instrument` holds `date`, and when it does not, whether one
 * the profile lists does, or how far the nearest stored text is. It says what the library holds,
 * never what the law was: a date no release holds is not assessed.
 */
export function dateCoverage(
  date: string,
  instrument: string,
  chosen: string | undefined,
  entries: readonly string[],
  library: readonly Pack[],
): DateCoverage {
  const byKey = (key: string) => library.find((p) => releaseKey(p) === key)
  const inUse = chosen ? byKey(chosen) : undefined
  if (!inUse) return { kind: 'unused' }
  if (covers(inUse, date)) return { kind: 'covered', pack: inUse }
  const line = releaseLines(entries).find((l) => l.instrument === instrument)
  const listed = (line?.keys ?? []).map(byKey).filter((p): p is Pack => !!p)
  const holds = listed.find((p) => covers(p, date))
  if (holds) return { kind: 'other', holds }
  // Judged across the listed releases and the one in use, which may be installed outside the profile.
  const windows = [...new Set([...listed, inUse])].map((p) => releaseWindow(p))
  const earlier = windows.filter((w) => w.through < date).map((w) => w.through)
  const later = windows.filter((w) => w.from > date).map((w) => w.from)
  const after = earlier.sort().at(-1)
  const before = later.sort()[0]
  if (after && before) return { kind: 'between', after, before }
  return before ? { kind: 'before', earliest: before } : { kind: 'after', latest: after ?? date }
}

/** A date gap's coverage in a sentence: what the library holds for the instrument round the date. */
export function dateCoverageText(coverage: DateCoverage, date: string): string {
  switch (coverage.kind) {
    case 'covered':
      return dateStanding(coverage.pack, date) === 'assumed'
        ? `Release ${coverage.pack.version} was last checked on ${releaseAssumption(coverage.pack)!.since} and is assumed unchanged since.`
        : `Release ${coverage.pack.version} holds ${date}.`
    case 'other':
      return `Release ${coverage.holds.version} holds ${date}; the case uses another.`
    case 'before':
      return `No stored release holds ${date}: the earliest starts ${coverage.earliest}.`
    case 'after':
      return `No stored release holds ${date}: the latest was checked to ${coverage.latest}.`
    case 'between':
      return `No stored release holds ${date}: one ends ${coverage.after} and the next starts ${coverage.before}.`
    case 'unused':
      return 'Not used in this case.'
  }
}

/** Moves a case to `target` for its instrument, carrying the answers asked the same way. */
export function moveToRelease(review: ReviewCase, target: Pack, library: readonly Pack[]): ReviewCase {
  const chosen = review.selected.find((k) => instrumentOf(k) === target.id)
  const current = library.find((p) => releaseKey(p) === chosen)
  const next = chooseRelease(review, target.id, target)
  return current && releaseKey(current) !== releaseKey(target) ? carryAnswers(next, current, target) : next
}
