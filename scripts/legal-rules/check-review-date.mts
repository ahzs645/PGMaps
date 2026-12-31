/** Report the stored windows used for a fresh case in each tool. No network or receipt writes. */
import { readFileSync } from 'node:fs'
import { refreshPlan } from '../../src/lib/legal/currentLaw'
import { z } from 'zod'
import { assess } from '../../packages/legal-rules/engine/evaluate'
import { releaseKey } from '../../packages/legal-rules/src/contract'
import { dateStanding, releaseWindow } from '../../packages/legal-rules/src/releaseWindow'
import { covers, releasesOn } from '../../src/lib/legal/review/releaseHistory'
import { REVIEW_SCOPES } from '../../src/lib/legal/review/scopes'
import { RANGE_RELEASE } from '../../src/pages/block-planning/review/rangeReview'
import { readPacks } from './read-packs'

if (process.argv.length > 3) throw Error('Pass one ISO date, or omit it for today in British Columbia.')
const plan = process.argv[2] === '--plan'
const report = plan || process.argv[2] === '--report'
const date = z.iso
  .date()
  .parse(
    (report ? undefined : process.argv[2]) ??
      new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver' }).format(new Date()),
  )
const library = readPacks()
const byKey = new Map(library.map((p) => [releaseKey(p), p]))
const scopes = [...Object.values(REVIEW_SCOPES), { id: 'grazing', releases: [RANGE_RELEASE] }]
// Select separately. A historical release offered to a block need not be offered to a landscape.
const uses = new Map<string, string[]>()
for (const scope of scopes) {
  if (!scope.releases.length || scope.releases.some((key) => !byKey.has(key)))
    throw Error(`Incomplete ${scope.id} profile`)
  for (const key of releasesOn(date, scope.releases, library)) uses.set(key, [...(uses.get(key) ?? []), scope.id])
}
const releases = [...uses].map(([key, scopes]) => {
  const p = byKey.get(key)!
  const covered = covers(p, date)
  const { findings } = assess(date, [p], []).releases[0]
  // A covered release may still leave a rule unassessed: the part it rests on was repealed.
  const outside = findings.filter((f) => f.status === 'outside_source_window').length
  if (covered ? outside === findings.length : outside !== findings.length)
    throw Error(`Date disagreement for ${key}`)
  // The tools assess an assumed release and say so; a formal legal release still needs the check itself.
  const standing = dateStanding(p, date)
  return { key, scopes, window: releaseWindow(p), standing, covered: standing === 'checked', rules: findings.length }
})
const gaps = releases.filter((r) => !r.covered)
const catalogue = (name: string) =>
  JSON.parse(readFileSync(new URL('../../packages/legal-rules/catalogue/' + name + '.json', import.meta.url), 'utf8'))
const pending = plan
  ? refreshPlan(
      gaps.map((row) => byKey.get(row.key)!),
      catalogue('sources').sources,
      catalogue('rule-quotes'),
    )
  : undefined
const total = (rows: typeof releases) => rows.reduce((n, r) => n + r.rules, 0)
console.log(
  JSON.stringify(
    {
      date,
      refreshPlan: pending,
      selectedReleases: releases.length,
      uncoveredReleases: gaps.length,
      assumedReleases: releases.filter((r) => r.standing === 'assumed').length,
      selectedRules: total(releases),
      outsideSourceWindow: total(gaps),
      assumedRules: total(releases.filter((r) => r.standing === 'assumed')),
      releases,
      limitation: 'Stored date coverage only. This command cannot confirm the current law or decide a case.',
    },
    null,
    2,
  ),
)
if (gaps.length && report) {
  console.warn(
    `::warning::${gaps.length} releases (${total(gaps)} rules) outside stored coverage on ${date}. Legal release blocked.`,
  )
} else if (gaps.length) process.exitCode = 1
