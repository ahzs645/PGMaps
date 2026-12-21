/** Local replay only. Never return case numbers, evidence, geometry, paths or review text. */
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { assess } from '../../packages/legal-rules/engine/evaluate'
import { releaseKey, type Pack } from '../../packages/legal-rules/src/contract'
import profile from '../../packages/legal-rules/forestry-profile.json'
import { covers, releaseLines, releaseOn } from '../../src/lib/legal/review/releaseHistory'
import { datedBacktestSchema, rerunDatedBacktest } from './backtest-dates'

const text = z.string().trim().min(1)
const label = z.strictObject({
  caseNumber: z.number().int().positive(),
  dateKind: z.enum(['permit', 'harvest']),
  date: z.iso.date(),
  pass: z.enum(['record', 'reviewer']),
  ordinal: z.number().int().nonnegative(),
  instrument: text,
  rule: text,
  outcome: z.enum(['review_required', 'outside_scope', 'condition_not_triggered', 'missing_evidence', 'indeterminate']),
  exception: z
    .strictObject({
      id: text,
      standing: z.enum(['pending', 'decided', 'unanswered', 'not_supported', 'proposed', 'supported', 'relied_on']),
    })
    .optional(),
  rationale: text,
  evidenceReference: text,
})
const panel = z.strictObject({
  format: z.literal('pgmaps-independent-review/v1'),
  casesSha256: z.string().regex(/^[0-9a-f]{64}$/),
  reviewedBy: text,
  professionalRole: text,
  reviewedOn: z.iso.date(),
  independentOfImplementation: z.literal(true),
  cohort: z.enum(['calibration', 'held-out']).optional(),
  recordedBeforeComparison: z.literal(true).optional(),
  labels: z.array(label).min(1),
})

/** Enumerate dated targets without loading the rule library or exposing claims, facts or findings. */
export function prepareDeterminations(bytes: Buffer) {
  const input = datedBacktestSchema.parse(JSON.parse(bytes.toString('utf8')))
  if (new Set(input.cases.map((c) => c.caseNumber)).size !== input.cases.length) throw Error('Duplicate case number')
  const labels = input.cases.flatMap((c) =>
    Object.entries(c.dates).flatMap(([dateKind, date]) =>
      Object.entries(c.passes).flatMap(([pass, scope]) =>
        Array.from({ length: 1 + (scope.crossings?.length ?? 0) }, (_, ordinal) => ({
          caseNumber: c.caseNumber,
          dateKind,
          date,
          pass,
          ordinal,
          instrument: '',
          rule: '',
          outcome: '',
          rationale: '',
          evidenceReference: '',
        })),
      ),
    ),
  )
  return {
    format: 'pgmaps-independent-review/v1',
    casesSha256: createHash('sha256').update(bytes).digest('hex'),
    cohort: '',
    recordedBeforeComparison: false,
    reviewedBy: '',
    professionalRole: '',
    reviewedOn: '',
    independentOfImplementation: false,
    labels,
  }
}

export function compareDeterminations(bytes: Buffer, raw: unknown, packs: Pack[], original = false) {
  const review = panel.parse(raw)
  if (!!review.cohort !== !!review.recordedBeforeComparison || (original && review.cohort === 'calibration'))
    throw Error('Record blind determinations for a single cohort.')
  if (createHash('sha256').update(bytes).digest('hex') !== review.casesSha256) throw Error('Evidence changed')
  const replay = rerunDatedBacktest(JSON.parse(bytes.toString('utf8')), packs, {
    useOriginalProfile: original,
    expectOriginalCounts: original,
  })
  const seen = new Set<string>()
  const covered = new Set<number>()
  const counts = { matched: 0, disagreed: 0, unrepresented: 0, outsideDates: 0, missingEvidence: 0, indeterminate: 0 }
  let missedReviews = 0,
    additionalReviews = 0
  for (const l of review.labels) {
    const key = JSON.stringify([l.caseNumber, l.dateKind, l.pass, l.ordinal, l.instrument, l.rule])
    if (seen.has(key)) throw Error('Duplicate target')
    seen.add(key)
    const index = replay.rows.findIndex(
      (r) =>
        r.caseNumber === l.caseNumber &&
        r.dateKind === l.dateKind &&
        r.date === l.date &&
        r.pass === l.pass &&
        r.ordinal === l.ordinal,
    )
    if (index < 0 || (l.exception && l.outcome !== 'review_required')) throw Error('Invalid target')
    covered.add(index)
    const release = replay.rows[index].releases.find((p) => p.release.split('@')[0] === l.instrument)
    const f = release?.findings.find((f) => f.rule === l.rule)
    if (l.outcome === 'indeterminate') counts.indeterminate++
    else if (!f) counts.unrepresented++
    else if (f.status === 'outside_source_window') counts.outsideDates++
    else if (f.status === 'missing_evidence' && l.outcome !== 'missing_evidence') counts.missingEvidence++
    else if (
      f.status === l.outcome &&
      f.exception?.id === l.exception?.id &&
      f.exception?.standing === l.exception?.standing
    )
      counts.matched++
    else {
      counts.disagreed++
      if (l.outcome === 'review_required' && f.status !== 'review_required') missedReviews++
      if (f.status === 'review_required' && (l.outcome === 'condition_not_triggered' || l.outcome === 'outside_scope'))
        additionalReviews++
    }
  }
  return {
    cohort: review.cohort ?? 'unassigned',
    missedReviews,
    additionalReviews,
    caseCount: replay.caseCount,
    targets: seen.size,
    reviewRows: replay.rows.length,
    unlabelledRows: replay.rows.length - covered.size,
    ...counts,
    limitation:
      'Agreement on specific review findings only. Reviewer independence is attested, not verified by software.',
  }
}

const reference = z.object({
  viaDate: z.string().nullish(),
  objective: z.string().nullish(),
  reference: z.array(
    z.object({
      vqo: z.string().nullish(),
      percent: z.unknown(),
      numerator: z.unknown(),
      denominator: z.unknown(),
      existingIncluded: z.unknown(),
      rating: z.string().nullish(),
      ratingBasis: z.string().nullish(),
    }),
  ),
})
const categories = ['P', 'R', 'PR', 'M', 'MM']
const objectives = ['Preservation', 'Retention', 'Partial retention', 'Modification', 'Maximum modification']
const grade = (s?: string | null) => categories.indexOf(s?.trim().toUpperCase() ?? '')
function reported(r: z.infer<typeof reference>['reference'][number], goal: number) {
  const rating = r.rating?.trim() ?? ''
  if (/^(?:well )?met(?:\s|$)/i.test(rating)) return true
  if (/^(?:clearly )?not met(?:\s|$)/i.test(rating)) return false
  // A form-wide judgement is not an independent label for each view.
  const rank = grade(rating)
  if (rank >= 0 && !r.ratingBasis?.match(/% alteration alone/i)) return rank <= goal
  return undefined
}

/** Use a month only if one release covers every day of it. Never guess an event date across a gap. */
function bounds(s: string | null | undefined) {
  if (z.iso.date().safeParse(s).success) return [s!, s!]
  if (!s || !/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) return
  const [y, m] = s.split('-').map(Number)
  return [s + '-01', new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)]
}

export function compareViews(raw: unknown[], packs: Pack[]) {
  const line = releaseLines(profile.viewReleases).find((l) => l.instrument === 'bc.omineca.visual-quality')!
  const library = packs.filter((p) => line.keys.includes(releaseKey(p)))
  if (!raw.length || library.length !== line.keys.length) throw Error('Incomplete input')
  const rows = {
    records: 0,
    missingMeasurement: 0,
    unclearScope: 0,
    missingDate: 0,
    outsideDates: 0,
    screened: 0,
    aboveRange: 0,
    monthOnly: 0,
    ratioDifferences: 0,
    ratioChangesTrigger: 0,
    ungraded: 0,
    metWithin: 0,
    metAbove: 0,
    notMetWithin: 0,
    notMetAbove: 0,
  }
  let withScreens = 0,
    withRatings = 0
  for (const c of raw.map((v) => reference.parse(v))) {
    let used = false,
      rated = false
    for (const r of c.reference) {
      rows.records++
      const { percent, numerator, denominator } = r
      // Require the underlying area pair. A percentage in a lookup table can describe
      // a different quantity entirely (for example a design or vegetation factor).
      if (
        typeof percent !== 'number' ||
        percent < 0 ||
        percent > 100 ||
        !Number.isFinite(percent) ||
        typeof numerator !== 'number' ||
        typeof denominator !== 'number' ||
        !(denominator > 0) ||
        numerator < 0 ||
        !Number.isFinite(numerator + denominator) ||
        numerator > denominator
      ) {
        rows.missingMeasurement++
        continue
      }
      const goal = grade(r.vqo ?? c.objective)
      if (goal < 0 || r.existingIncluded !== true) {
        rows.unclearScope++
        continue
      }
      const span = bounds(c.viaDate)
      if (!span) {
        rows.missingDate++
        continue
      }
      const key = releaseOn(span[0], line, library)
      const p = library.find((p) => releaseKey(p) === key)!
      if (!span.every((day) => covers(p, day))) {
        rows.outsideDates++
        continue
      }
      const vqo = objectives[goal]
      const screen = (area: number) => {
        const result = assess(
          span[0],
          [p],
          [
            {
              format: 'pgmaps-legal-facts/v1',
              pack: p.id,
              version: p.version,
              source: 'External reference sensitivity only',
              facts: [
                { id: 'vqo', value: vqo },
                { id: 'perspective', value: area },
              ],
            },
          ],
        )
        const f = result.releases[0].findings.find((f) => f.rule === 'over-' + vqo.toLowerCase().replace(/ /g, '-'))
        if (!f || !['review_required', 'condition_not_triggered'].includes(f.status)) throw Error('No numeric screen')
        return f.status === 'review_required'
      }
      const over = screen(percent)
      const ratio = (100 * numerator) / denominator
      if (Math.abs(percent - ratio) > 0.05 + 1e-9) rows.ratioDifferences++
      if (over !== screen(ratio)) rows.ratioChangesTrigger++
      if (span[0] !== span[1]) rows.monthOnly++
      used = true
      rows.screened++
      if (over) rows.aboveRange++
      const met = reported(r, goal)
      if (met === undefined) {
        rows.ungraded++
        continue
      }
      rated = true
      if (met) rows[over ? 'metAbove' : 'metWithin']++
      else rows[over ? 'notMetAbove' : 'notMetWithin']++
    }
    if (used) withScreens++
    if (rated) withRatings++
  }
  return {
    files: raw.length,
    withScreens,
    withRatings,
    ...rows,
    limitation:
      'Report-date guide comparison. Rows can share a viewpoint or judgement. No order applicability, harvest legality or independent legal accuracy inferred.',
  }
}
