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
  scanReview: z
    .strictObject({
      transcriptionSha256: z.string().regex(/^[a-f0-9]{64}$/),
      reviewSha256: z.string().regex(/^[a-f0-9]{64}$/),
      reviewedOn: date,
    })
    .optional(),
})
const notRead = z.strictObject({ notRead: z.string().min(1) })
const releaseResult = z.union([
  z.strictObject({ confirmed: z.literal(true) }),
  z.strictObject({ confirmed: z.literal(false), why: z.array(z.string().min(1)).min(1) }),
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

/** How a check says a scanned order still waits for a person (`currentLaw.ts`): nothing in it was found changed. */
export const UNSIGNED_SCAN = 'confirm all six quotes on the scanned page with a dated human review.'

/** What a review takes as given about a release past its last confirmed day. */
export interface Assumption {
  /** The last day the release's sources were confirmed; the law is assumed unchanged after it. */
  since: string
  /** Scanned orders, by catalogue id, whose quotes no person has signed off. */
  unsigned: string[]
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
 * (`catalogue/assumed-current.json`), or null. It never holds for a dated release, or once a later
 * check found a change: only a source it could not read, or a scan nobody has signed off, leaves it.
 */
export function assumptionOf(
  pack: Pick<Pack, 'id' | 'version' | 'coverage' | 'historical'>,
  checks: CurrentChecks,
  assumed: readonly string[],
): Assumption | null {
  const key = pack.id + '@' + pack.version
  if (pack.historical || !assumed.includes(key)) return null
  const since = windowOf(pack, checks).through
  const later = checks.checks.flatMap((c) => {
    const result = c.on > since ? c.releases[key] : undefined
    return result && !result.confirmed ? [result.why] : []
  })
  const unsigned = (why: string) => why.endsWith(': ' + UNSIGNED_SCAN)
  if (later.flat().some((why) => !unsigned(why) && !/^\S+ was not read[.:]/.test(why))) return null
  return { since, unsigned: (later.at(-1) ?? []).filter(unsigned).map((why) => why.slice(0, why.indexOf(':'))) }
}
