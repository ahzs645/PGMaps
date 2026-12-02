/**
 * Reading aids (`packages/legal-rules/catalogue/reading-aids.json`): an order, policy or letter read
 * beside a rule of a shipped release, kept out of the release so a release and its dated windows
 * never change for one (`docs/legal-review.md`, **Reading aids**).
 *
 * - A `context` aid is policy or a letter shown beside the finding, as a release's own `context` is:
 *   never the finding's basis, and it binds nobody.
 * - An `evidence` aid adds a row to what a reviewer may record for an exception the release already
 *   lists. It adds no exception, question or fact, and the evaluator never reads it. With `ground`,
 *   a current ground read that maps one of those ground instruments offers itself for the row, used
 *   only on the reviewer's click (`groundSignals`, `ground/caseOffers.ts`).
 *
 * Aids are keyed by instrument and rule id, so every release that keeps those ids reads the same aid,
 * and each holds from its own date. `readingAids.test.ts` checks every aid against the releases, the
 * source catalogue and the source's transcription. DOM- and network-free.
 */
import raw from '../../../packages/legal-rules/catalogue/reading-aids.json'
import catalogue from '../../../packages/legal-rules/catalogue/sources.json'
import type { Pack, Rule } from '../../../packages/legal-rules/src/contract'

export interface AidTarget {
  instrument: string
  rule: string
  exception?: string
}

interface AidBase {
  id: string
  on: AidTarget
  /** The first date the aid is read beside the rule: never before its source was made. */
  from: string
  /** The last date, when the source stopped applying. */
  through?: string
  /** A catalogue id (`catalogue/sources.json`). */
  source: string
  provision: string
  /** Words the source prints in that provision, word for word from its transcription. */
  quote: string
  /** What the source adds, in plain words. */
  note: string
}
export type ContextAid = AidBase & { kind: 'context' }
export type EvidenceAid = AidBase & {
  kind: 'evidence'
  on: AidTarget & { exception: string }
  /** The evidence row's label, as the claim stores it. */
  label: string
  /** Ground catalogue instruments (`ground/instruments.json`) whose mapped presence is offered for the row. */
  ground?: string[]
}
export type ReadingAid = ContextAid | EvidenceAid

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Reads the catalogue strictly: an aid that does not read is an error, never left out. */
export function parseReadingAids(value: unknown): ReadingAid[] {
  const fail = (why: string): never => {
    throw Error(`Reading aids: ${why}`)
  }
  const obj = (v: unknown, at: string) =>
    v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : fail(`${at} is not an object`)
  const text = (v: unknown, at: string) => (typeof v === 'string' && v.trim() ? v : fail(`${at} is not text`))
  const date = (v: unknown, at: string) => (typeof v === 'string' && DATE.test(v) ? v : fail(`${at} is not a date`))
  const root = obj(value, 'the file')
  if (root.format !== 'pgmaps-reading-aids/v1') fail('the format is not pgmaps-reading-aids/v1')
  if (!Array.isArray(root.aids)) fail('aids is not a list')
  const seen = new Set<string>()
  return (root.aids as unknown[]).map((item, i) => {
    const a = obj(item, `aid ${i + 1}`)
    const id = text(a.id, `aid ${i + 1}'s id`)
    if (seen.has(id)) fail(`${id} is listed twice`)
    seen.add(id)
    const on = obj(a.on, `${id}'s on`)
    const target: AidTarget = {
      instrument: text(on.instrument, `${id}'s instrument`),
      rule: text(on.rule, `${id}'s rule`),
      ...(on.exception === undefined ? {} : { exception: text(on.exception, `${id}'s exception`) }),
    }
    const base: AidBase = {
      id,
      on: target,
      from: date(a.from, `${id}'s from`),
      ...(a.through === undefined ? {} : { through: date(a.through, `${id}'s through`) }),
      source: text(a.source, `${id}'s source`),
      provision: text(a.provision, `${id}'s provision`),
      quote: text(a.quote, `${id}'s quote`),
      note: text(a.note, `${id}'s note`),
    }
    if (base.through && base.through < base.from) fail(`${id} ends before it starts`)
    if (a.kind === 'context') {
      if (target.exception) fail(`${id} is context: it names no exception`)
      return { ...base, kind: 'context' as const }
    }
    if (a.kind !== 'evidence') fail(`${id}'s kind is neither context nor evidence`)
    if (!target.exception) fail(`${id} is evidence: it names the exception it is evidence for`)
    const ground = a.ground === undefined ? undefined : a.ground
    if (ground !== undefined && (!Array.isArray(ground) || !ground.length)) fail(`${id}'s ground is not a list`)
    return {
      ...base,
      kind: 'evidence' as const,
      on: target as EvidenceAid['on'],
      label: text(a.label, `${id}'s label`),
      ...(ground ? { ground: (ground as unknown[]).map((g, j) => text(g, `${id}'s ground ${j + 1}`)) } : {}),
    }
  })
}

export const READING_AIDS: readonly ReadingAid[] = parseReadingAids(raw)

/** Whether an aid is read on a review's date. */
export const aidHolds = (aid: ReadingAid, date: string) => aid.from <= date && (!aid.through || date <= aid.through)

const sources = new Map(
  (catalogue.sources as { id: string; title: string; url: string }[]).map((s) => [s.id, s] as const),
)

/** Policy or a letter shown beside a finding: the release's own `context` or a reading aid's. */
export interface ShownContext {
  /** `id` is the catalogue id, given when the document address alone would name another source. */
  source: { id?: string; title: string; url: string }
  provision: string
  note: string
  /** The reading aid it comes from; absent for the release's own context. */
  aid?: string
}

/** The context aids read beside a rule on a date (every date when none is given). */
export const contextAids = (instrument: string, rule: string, date?: string) =>
  READING_AIDS.filter(
    (a): a is ContextAid =>
      a.kind === 'context' && a.on.instrument === instrument && a.on.rule === rule && (!date || aidHolds(a, date)),
  )

/** The evidence aids read on a date (every date when none is given), for one rule and exception when named. */
export const evidenceAids = (date?: string, on?: AidTarget) =>
  READING_AIDS.filter(
    (a): a is EvidenceAid =>
      a.kind === 'evidence' &&
      (!date || aidHolds(a, date)) &&
      (!on || (a.on.instrument === on.instrument && a.on.rule === on.rule && a.on.exception === on.exception)),
  )

/** The catalogue's title and address for an aid's source. */
export function aidSource(aid: ReadingAid): ShownContext['source'] {
  const s = sources.get(aid.source)
  if (!s) throw Error(`Reading aid ${aid.id}: ${aid.source} is not in the source catalogue`)
  return { id: s.id, title: s.title, url: s.url }
}

/**
 * Everything read beside a rule's finding: the release's own context, then the aids holding on the
 * review's date (`'every date'` for a list of all of them; none when no date is given).
 */
export function contextBeside(pack: Pack, rule: Rule, date?: string | 'every date'): ShownContext[] {
  const own = (rule.context ?? []).flatMap((c) => {
    const source = pack.sources.find((s) => s.id === c.source)
    return source ? [{ source: { title: source.title, url: source.url }, provision: c.provision, note: c.note }] : []
  })
  if (!date) return own
  const aids = contextAids(pack.id, rule.id, date === 'every date' ? undefined : date).map((a) => ({
    source: aidSource(a),
    provision: a.provision,
    note: a.note,
    aid: a.id,
  }))
  return [...own, ...aids]
}

/** The evidence rows an exception asks for on a date: the release's own, then the aids' not already listed (none without a date). */
export function evidenceRows(pack: Pack, rule: Rule, exception: string, date?: string): string[] {
  const own = rule.exceptions?.find((x) => x.id === exception)?.evidence ?? []
  if (!date) return own
  const aids = evidenceAids(date, { instrument: pack.id, rule: rule.id, exception }).map((a) => a.label)
  return [...own, ...aids.filter((label) => !own.includes(label))]
}
