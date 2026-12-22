import { z } from 'zod'
import type { Pack } from './contract'

/**
 * Checks that a current release's sources still print what the release was read from
 * (`catalogue/current-checks.json`, written by `scripts/legal-rules/check-current-law.ts`).
 *
 * A release covers the dates its stored texts were read on (`coverage`). A check on a later day
 * that finds every source unchanged extends a current release's window to that day, without
 * changing the release: its rules, quotes and stored window stay as published. A dated release
 * (`historical`) reads a past text whose window is fixed, so a check never moves it. A check
 * that finds a change, or cannot read a source, extends nothing: the release then needs a
 * successor read from the new text.
 */

const date = z.iso.date()
const hash = z.string().regex(/^[0-9a-f]{16,64}$/)
const civixSource = z.strictObject({
  /** The date BC Laws prints the consolidation as current to, as the page said on the check's day. */
  printedCurrentTo: date.nullable(),
  xmlSha256: hash,
  pointInTimeSha256: hash,
  /** Each cited section's numbered blocks as read that day; equal to the stored text's. */
  sections: z.record(z.string(), hash),
})
const orderSource = z.strictObject({
  pdfSha256: hash,
  bytes: z.number().int().positive(),
  /** False for a scanned order, whose quotes were read from the page images. */
  textLayer: z.boolean(),
  quotes: z.number().int().nonnegative(),
  quotesFound: z.number().int().nonnegative(),
  /** A scan taken on the owner's word that the order is in place (`assumed-current.json`), not on a review of its quotes. */
  accepted: z.literal(true).optional(),
  scanReview: z
    .strictObject({
      transcriptionSha256: z.string().regex(/^[a-f0-9]{64}$/),
      reviewSha256: z.string().regex(/^[a-f0-9]{64}$/),
      reviewedOn: date,
    })
    .optional(),
})
const notRead = z.strictObject({ notRead: z.string().min(1) })
/** A part of the law found repealed or withdrawn, the day it ended and the rules that rested on it. */
const endedPart = z.strictObject({ law: z.string().min(1), part: z.string().min(1), on: date, rules: z.array(z.string()) })
export type EndedPart = z.infer<typeof endedPart>
/** The owner's decisions on what may be assumed (`catalogue/assumed-current.json`). */
export const assumedCurrentSchema = z.strictObject({
  format: z.literal('pgmaps-assumed-current/v1'),
  about: z.string(),
  decidedOn: date,
  decidedBy: z.string().min(1),
  releases: z.array(z.string()),
  acceptedOrders: z.array(z.strictObject({ source: z.string().min(1), basis: z.string().min(1) })),
  withdrawn: z.array(endedPart.extend({ release: z.string(), basis: z.string().min(1) })),
})
export type AssumedCurrent = z.infer<typeof assumedCurrentSchema>
const releaseResult = z.union([
  z.strictObject({ confirmed: z.literal(true) }),
  z.strictObject({ confirmed: z.literal(false), why: z.array(z.string().min(1)).min(1), ended: z.array(endedPart).optional() }),
])
export const currentChecksSchema = z.strictObject({
  format: z.literal('pgmaps-current-law-checks/v1'),
  about: z.string(),
  checks: z.array(
    z.strictObject({
      on: date,
      sources: z.record(z.string(), z.union([civixSource, orderSource, notRead])),
      /** Policy and letters cited only as context: never checked, and never what a window rests on. */
      context: z.array(z.string()),
      releases: z.record(z.string(), releaseResult),
    }),
  ),
})
export type CurrentChecks = z.infer<typeof currentChecksSchema>
export type CurrentCheck = CurrentChecks['checks'][number]
export type CheckedSource = CurrentCheck['sources'][string]

export function parseCurrentChecks(raw: unknown): CurrentChecks {
  const record = currentChecksSchema.parse(raw)
  for (let i = 1; i < record.checks.length; i++)
    if (record.checks[i].on <= record.checks[i - 1].on) throw Error('Current-law checks must be in date order.')
  // Keep the original receipts on disk. Four legacy PG TSA checks resolved the shared
  // PDF as guidance and never read the order. Never use those entries to extend coverage.
  for (const check of record.checks) {
    const key = 'bc.pgtsa.biodiversity@1.3.0'
    const order = check.sources['bc.pgtsa.2004']
    if (check.releases[key]?.confirmed && !(order && 'pdfSha256' in order)) {
      if (check.on > '2026-12-04') throw Error('Missing Prince George TSA order receipt.')
      check.releases[key] = { confirmed: false, why: ['Legacy check omitted the binding Prince George TSA order.'] }
    }
  }
  return record
}

/** How a check says a scanned order still waits for a review of its quotes (`currentLaw.ts`). */
export const UNSIGNED_SCAN = 'confirm all six quotes on the scanned page with a dated human review.'
/** How a check ends the reason for a section repealed or gone from the text. */
export const REPEALED = 'is repealed or gone from the current text.'

/** What a review takes as given about a release past its last confirmed day. */
export interface Assumption {
  /** The last day the release's sources were confirmed. */
  since: string
  /** What later checks found reworded: the rules still use the stored wording. */
  changed: string[]
  /** Parts repealed or withdrawn since: their rules are not assessed from that day. */
  ended: EndedPart[]
}

/**
 * The checks with the owner's accepted orders taken as in place: a release held back only by such a
 * scan counts as confirmed that day. Any other reason, a different PDF included, still holds it.
 */
export function acceptOrders(checks: CurrentChecks, accepted: readonly string[]): CurrentChecks {
  const waits = new Set(accepted.map((id) => `${id}: ${UNSIGNED_SCAN}`))
  return {
    ...checks,
    checks: checks.checks.map((check) => ({
      ...check,
      releases: Object.fromEntries(
        Object.entries(check.releases).map(([key, result]) => [
          key,
          !result.confirmed && result.why.every((why) => waits.has(why)) ? { confirmed: true as const } : result,
        ]),
      ),
    })),
  }
}

/** The last check that confirmed this release, or null. Never for a dated release. */
export function lastConfirmation(
  pack: Pick<Pack, 'id' | 'version' | 'coverage' | 'historical'>,
  checks: CurrentChecks,
): CurrentCheck | null {
  if (pack.historical) return null
  const key = pack.id + '@' + pack.version
  for (let i = checks.checks.length - 1; i >= 0; i--) {
    const check = checks.checks[i]
    if (check.releases[key]?.confirmed && check.on > pack.coverage.through) return check
  }
  return null
}

/** The window a release covers: its own, extended to the day of the last check that confirmed it. */
export function windowOf(
  pack: Pick<Pack, 'id' | 'version' | 'coverage' | 'historical'>,
  checks: CurrentChecks,
): { from: string; through: string; checkedOn?: string } {
  const check = lastConfirmation(pack, checks)
  return check
    ? { from: pack.coverage.from, through: check.on, checkedOn: check.on }
    : { from: pack.coverage.from, through: pack.coverage.through }
}

/**
 * The owner's assumption that a current release still states the law after its last confirmed day
 * (`catalogue/assumed-current.json`), or null. It never holds for a dated or superseded release. A
 * later check's findings go with it: what was reworded, and the parts that ended.
 */
export function assumptionOf(
  pack: Pick<Pack, 'id' | 'version' | 'coverage' | 'historical'>,
  checks: CurrentChecks,
  assumed: Pick<AssumedCurrent, 'releases' | 'withdrawn'>,
): Assumption | null {
  const key = pack.id + '@' + pack.version
  if (pack.historical || !assumed.releases.includes(key)) return null
  const since = windowOf(pack, checks).through
  const later = checks.checks.flatMap((c) => {
    const result = c.on > since ? c.releases[key] : undefined
    return result && !result.confirmed ? [result] : []
  })
  const nothingFound = (why: string) => why.endsWith(': ' + UNSIGNED_SCAN) || /^\S+ was not read[.:]/.test(why)
  const ended = new Map<string, EndedPart>()
  const found = [
    ...later.flatMap((r) => r.ended ?? []),
    ...assumed.withdrawn.filter((w) => w.release === key).map(({ law, part, on, rules }) => ({ law, part, on, rules })),
  ]
  // Every later check finds the same repeal again: the earliest day stands.
  for (const e of found) {
    const seen = ended.get(e.law + ' ' + e.part)
    if (!seen || e.on < seen.on) ended.set(e.law + ' ' + e.part, e)
  }
  return {
    since,
    changed: [...new Set(later.flatMap((r) => r.why))].filter((why) => !nothingFound(why) && !why.endsWith(REPEALED)),
    ended: [...ended.values()],
  }
}
