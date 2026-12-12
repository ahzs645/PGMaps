/** Offline date coverage and conditional FPPR s.64(1)(b) replay. See docs/research/forestry-rule-checks.md. */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { assess } from '../../packages/legal-rules/engine/evaluate'
import profile from '../../packages/legal-rules/forestry-profile.json'
import { releaseKey, type Scalar } from '../../packages/legal-rules/src/contract'
import { covers, releaseLines, releaseOn } from '../../src/lib/legal/review/releaseHistory'
import { readPacks } from './read-packs'

if (process.argv.length !== 3) throw Error('Pass a RESULTS snapshot from sample_results.py.')
const snapshot = readFileSync(process.argv[2])
const rows = z
  .array(
    z.strictObject({
      date: z.iso.date(),
      units: z.number().int().nonnegative(),
      candidateHa: z.number().positive().nullable(),
    }),
  )
  .min(1)
  .parse(JSON.parse(snapshot.toString('utf8')))
const line = releaseLines(profile.blockReleases).find((l) => l.instrument === 'bc.fppr')!
const library = readPacks().filter((p) => line.keys.includes(releaseKey(p)))
if (library.length !== line.keys.length) throw Error('Incomplete FPPR library')

const byRelease: Record<string, number> = {}
const datesOnly: Record<string, number> = {}
const conditional: Record<string, number> = {}
const discrepancies: string[] = []
// A second run uses this profile's example date to stress the new claims. None
// of the public attributes establishes a purpose, design, approval or exemption.
const current = library.find((p) => releaseKey(p) === line.keys[0])!
if (!covers(current, profile.assessmentDate)) throw Error('Current fixture date is uncovered')
const claims = ['salvage', 'sanitation', 'natural-design', 'fsp-result', 'fop-exemption']
const unanswered: Record<string, number> = {}

const count = (table: Record<string, number>, key: string) => {
  table[key] = (table[key] ?? 0) + 1
}
for (const [i, row] of rows.entries()) {
  const key = releaseOn(row.date, line, library)
  const p = library.find((pack) => releaseKey(pack) === key)!
  const covered = library.filter((pack) => covers(pack, row.date))
  if (covered.length > 1 || (covered.length && releaseKey(covered[0]) !== key)) throw Error('Ambiguous release')
  count(byRelease, covered.length ? key : 'outside_source_window')
  const check = (facts: Record<string, Scalar>, expected: string, counts: Record<string, number>) => {
    const report = assess(
      row.date,
      [p],
      [
        {
          format: 'pgmaps-legal-facts/v1',
          pack: p.id,
          version: p.version,
          source: 'Public RESULTS sensitivity test only',
          facts: Object.entries(facts).map(([id, value]) => ({ id, value })),
        },
      ],
    )
    const status = report.releases[0].findings.find((f) => f.rule === 'limit-60')?.status
    if (!status || report.bindingDecision) throw Error('Missing or binding size screen')
    count(counts, status)
    const want = covered.length ? expected : 'outside_source_window'
    if (status !== want) discrepancies.push(`Row ${i + 1}, ${key} expected ${want}, got ${status}`)
  }
  check({}, 'missing_evidence', datesOnly)
  // Deliberately hypothetical. The public rows do not establish scope, site-plan NAR or an exception.
  // Compare against the statutory 60 ha boundary independently of the installed pack parameters.
  const ha = row.candidateHa
  if (!row.units && ha !== null) throw Error('Area without a standards unit')
  check(
    { applicable: true, holder: true, minor: false, region: 'Omineca', ...(ha === null ? {} : { nar: ha }) },
    ha === null ? 'missing_evidence' : ha > 60 ? 'review_required' : 'condition_not_triggered',
    conditional,
  )
  if (ha !== null && ha > 60)
    for (const exception of claims) {
      const trial = assess(
        profile.assessmentDate,
        [current],
        [
          {
            format: 'pgmaps-legal-facts/v1',
            pack: current.id,
            version: current.version,
            source: 'Hypothetical claim using public candidate area only',
            facts: Object.entries({ applicable: true, holder: true, minor: false, region: 'Omineca', nar: ha }).map(
              ([id, value]) => ({ id, value }),
            ),
            claims: [{ rule: 'limit-60', exception }],
          },
        ],
      )
      const f = trial.releases[0].findings.find((f) => f.rule === 'limit-60')
      if (
        f?.status !== 'review_required' ||
        !('exception' in f) ||
        f.exception?.standing !== 'unanswered' ||
        trial.bindingDecision
      )
        discrepancies.push(`Row ${i + 1}: ${exception} needs distinct evidence`)
      else count(unanswered, exception)
    }
}
console.log(
  JSON.stringify(
    {
      sampleSha256: createHash('sha256').update(snapshot).digest('hex'),
      openings: rows.length,
      distinctDates: new Set(rows.map((r) => r.date)).size,
      standardsUnits: rows.reduce((n, r) => n + r.units, 0),
      candidatesWithheld: rows.filter((r) => r.candidateHa === null).length,
      byRelease,
      datesOnly,
      conditional,
      hypotheticalClaims: { date: profile.assessmentDate, release: releaseKey(current), unanswered },
      discrepancies,
      limitation:
        'Screening sensitivity only. Neither the legal event date, statutory net area nor compliance was verified.',
    },
    null,
    2,
  ),
)
if (discrepancies.length) process.exitCode = 1
