import { createHash } from 'node:crypto'
import { dirname } from 'node:path'
import { existsSync, realpathSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { z } from 'zod'
import { base, catalogue as c, edition, hash, history, read } from './inputs.mts'
import {
  engineRevision,
  fields,
  keys,
  labels,
  observation,
  projectSchema,
  vancouverDay,
  siteSchema,
  savedInputs,
} from '../../src/maps/bcassessment/bylaws/municipal/model.ts'
import { evaluate } from '../../src/maps/bcassessment/bylaws/municipal/engine.ts'

const research = 'docs/research/prince-george-bylaws/'
const problems: string[] = []
assert.equal(engineRevision, edition, 'Regenerate the engine revision and replay with npm run municipal:stamp')
assert.deepEqual(observation.previous, [...new Set(observation.previous)].sort())
for (const day of observation.previous) assert(z.iso.date().safeParse(day).success && day < observation.observed)
const today = vancouverDay()
assert.equal(
  hash(base + 'catalogue.json'),
  observation.catalogue,
  'Check catalogue provenance and regenerate observation',
)
assert.equal(hash(research + 'bylaws.csv'), observation.inventory, 'City inventory does not match observation')
assert.equal(new Set(c.register.map((v) => v.id)).size, c.register.length)
assert.equal(Object.keys(c.sources).length, Object.keys(observation.documents).length)
for (const [number, source] of Object.entries(c.sources)) {
  assert.match(source.sha256, /^[0-9a-f]{64}$/)
  assert(c.register.some((r) => r.number.split(',')[0] === number && !r.missing))
}
const ids = new Set<string>()
let uses = 0,
  limits = 0
for (const [code, zone] of Object.entries(c.zones)) {
  assert.match(code, /^[A-Z]+\d*$/)
  assert(zone.uses.length > 0 && zone.headings.length > 0)
  uses += zone.uses.length
  limits += zone.limits.length
  for (const row of [...zone.uses, ...zone.headings, ...zone.limits]) {
    assert(
      row.clause.startsWith(zone.section + '.') && row.page >= zone.page && row.page < 227,
      code + ' ' + row.clause,
    )
  }
  for (const l of zone.limits) {
    assert(
      (l.field === 'density' || Object.prototype.hasOwnProperty.call(fields, l.field)) &&
        Number.isFinite(l.value) &&
        l.value >= 0,
    )
    const id = [code, l.scope, l.clause, l.field, l.op].join('.')
    assert(!ids.has(id), id)
    ids.add(id)
  }
}
for (const x of history.exhibits)
  assert(history.amendments.some((a) => a.number === x.number && a.adopted === x.adopted))
console.log(
  c.register.length +
    ' records, ' +
    Object.keys(c.sources).length +
    ' pinned PDFs, ' +
    Object.keys(c.zones).length +
    ' zones, ' +
    uses +
    ' use rows, ' +
    limits +
    ' scalar baselines.',
)
console.log('Municipal edition ' + edition + ' · public observation ' + observation.observed)
if (observation.observed !== today) problems.push('Refresh City register and PDF observation for ' + today + '.')
const reportPath = research + 'municipal-backtest.json'
const replay = existsSync(reportPath) ? read(reportPath) : null
if (
  replay?.edition !== edition ||
  replay.date !== observation.observed ||
  replay.exhibits.total !== history.exhibits.length ||
  replay.parcelComparison.unknownCodes !== 0 ||
  replay.parcelComparison.crossCheck?.matchingCodes !== replay.parcelComparison.different ||
  !replay.applications.dpLocated
)
  problems.push('Refresh dated municipal-backtest.json for this code and rule edition.')
const reconciliationMatches = (value: { sourceFile: string; decisions: { feature: number }[] }) => {
  const features = value.decisions.map((d) => d.feature).sort((a, b) => a - b)
  return (
    value.sourceFile === replay?.sourceFile &&
    features.length === replay.parcelComparison.different &&
    new Set(features).size === features.length &&
    createHash('sha256').update(JSON.stringify(features)).digest('hex') === replay.parcelComparison.queueDigest
  )
}
const unresolved = [
  ...c.register.filter((r) => r.missing).map((r) => r.number),
  ...new Set<string>(replay?.exhibits.discrepancies.map((e: { number: string }) => e.number) ?? []),
  '9436',
  '9591',
  '7850-5.18',
  '7850-RT1',
]
if (process.argv.includes('--prepare')) {
  const [target, ...inputs] = process.argv.slice(process.argv.indexOf('--prepare') + 1)
  const outside = (file: string) =>
    !realpathSync(file).startsWith(realpathSync('.') + '/') && realpathSync(file) !== realpathSync('.')
  if (!target || !outside(dirname(target)) || !inputs.every(outside))
    throw Error('Use paths outside this checkout for reviewer inputs and output.')
  const cases = inputs.map((file, i) => {
    const parsed = (() => {
      try {
        return savedInputs(read(file))
      } catch {
        throw Error('Invalid saved review or edition mismatch.')
      }
    })()
    if (!parsed.site.pid || !parsed.project.work.length || parsed.project.date !== observation.observed)
      throw Error('Select a project, PID and the latest observation date before exporting.')
    return {
      cohort: '',
      projectGroup: '',
      evidenceReference: '',
      caseId: 'case-' + (i + 1),
      ...parsed,
      determination: '',
      expected: [],
    }
  })
  const queue = process.env.MUNICIPAL_QUEUE_FILE
  if (queue && !outside(queue)) throw Error('Use a private queue outside the repository.')
  const reconciliation = {
    sourceFile: replay?.sourceFile,
    decisions: [] as { feature: number; authority: string; conclusion: string }[],
  }
  if (queue) {
    const raw = z
      .object({
        reconciliation: z.object({
          sourceFile: z.string(),
          decisions: z.array(z.object({ feature: z.number().int().nonnegative() })),
        }),
      })
      .safeParse(read(queue))
    if (!raw.success || !reconciliationMatches(raw.data.reconciliation))
      throw Error('The zoning queue does not match the pinned replay.')
    reconciliation.decisions = raw.data.reconciliation.decisions.map(({ feature }) => ({
      feature,
      authority: '',
      conclusion: '',
    }))
  }
  const packet = {
    reconciliation,
    edition,
    asOf: observation.observed,
    authoritativeSources: '',
    reviewer: '',
    qualification: '',
    reviewedOn: '',
    independent: false,
    reviewEvidence: '',
    dispositions: Object.fromEntries(unresolved.map((n) => [n, ''])),
    cases,
  }
  writeFileSync(target, JSON.stringify(packet, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  console.log(
    'Prepared ' +
      cases.length +
      ' cases. Keep the packet private. Record independent findings before comparing outputs.',
  )
  process.exit(0)
}
const reference = z.string().trim().min(4)
const check = z.strictObject({
  id: z.string().min(1),
  status: z.enum(keys(labels)),
  clause: z.string().trim().min(1),
  manualDecision: reference.optional(),
})
const receipt = z.strictObject({
  edition: z.literal(edition),
  asOf: z.literal(observation.observed),
  authoritativeSources: reference,
  reviewer: reference,
  qualification: reference,
  independent: z.literal(true),
  reviewedOn: z.iso.date(),
  reviewEvidence: reference,
  dispositions: z.record(z.string(), reference),
  reconciliation: z
    .strictObject({
      sourceFile: z.string(),
      decisions: z.array(
        z.strictObject({ feature: z.number().int().nonnegative(), authority: reference, conclusion: reference }),
      ),
    })
    .optional(),
  cases: z
    .array(
      z.strictObject({
        caseId: reference,
        cohort: z.enum(['calibration', 'held-out']),
        projectGroup: reference,
        determination: reference,
        evidenceReference: reference,
        site: siteSchema,
        project: projectSchema,
        expected: z.array(check).min(1),
      }),
    )
    .min(1),
})
const privateFile = process.env.MUNICIPAL_REVIEW_FILE
const path = privateFile || research + 'municipal-public-review.json'
if (privateFile && realpathSync(privateFile).startsWith(realpathSync('.') + '/'))
  throw Error('Keep private review evidence outside the checkout.')
if (!existsSync(path)) {
  if (replay?.parcelComparison.different)
    problems.push('Reconcile ' + replay.parcelComparison.different + ' zoning records with dated City evidence.')
  problems.push('Missing independent professional cases and dated authoritative source review.')
  problems.push('Record authoritative dispositions for ' + unresolved.join(', ') + '.')
} else {
  const bundle = receipt.safeParse(read(path))
  if (!bundle.success) throw Error('Invalid review packet or wrong edition. No case details printed.')
  const review = bundle.data
  if (review.reviewedOn < review.asOf || review.reviewedOn > today)
    problems.push('Review date outside the observation window.')
  for (const id of unresolved) if (!review.dispositions[id]) problems.push('Missing disposition for ' + id)
  if (replay?.parcelComparison.different && (!review.reconciliation || !reconciliationMatches(review.reconciliation)))
    problems.push('Missing or mismatched City zoning decisions for this replay.')
  const assignments = new Map<string, string>()
  const unique = new Set<string>(),
    covered = new Set<string>()
  const families = new Set<string>()
  let decisions = 0,
    differences = 0
  for (const item of review.cases) {
    if (
      unique.has(item.caseId) ||
      !item.project.work.length ||
      item.project.date !== observation.observed ||
      item.site.outsideCity ||
      !item.site.pid
    )
      throw Error('Duplicate or out-of-scope case')
    unique.add(item.caseId)
    for (const key of ['pid:' + item.site.pid, 'project:' + item.projectGroup.trim().toLowerCase()]) {
      if (assignments.has(key) && assignments.get(key) !== item.cohort)
        throw Error('Keep related projects and parcels in one cohort.')
      assignments.set(key, item.cohort)
    }
    if (item.cohort === 'calibration') continue
    const actual = evaluate(c, item.site, item.project, history)
    if (new Set(item.expected.map((e) => e.id)).size !== item.expected.length) throw Error('Duplicate case finding')
    for (const e of item.expected) {
      const match = actual.findings.find((f) => f.id === e.id)
      decisions++
      if (!match || match.status !== e.status || match.clause !== e.clause) differences++
      else if (['within', 'outside', 'inactive'].includes(match.status)) {
        covered.add(match.bylaw)
        if (match.bylaw === '7850' && /\.(principal|accessory|secondary|subdivision)\./.test(match.id))
          families.add(match.id.split('.')[1] + '.' + match.status)
        if (match.id === 'parking' || match.id.endsWith('.units'))
          families.add(match.id === 'parking' ? 'parking' : 'density')
      } else if (
        match.status === 'review' &&
        ['sign', 'highway', 'servicing', 'heritage', 'planning', 'fees', 'garbage', 'bia'].includes(match.id)
      ) {
        // These sources provide referrals only. A case-specific manual disposition must accompany each.
        if (e.manualDecision) covered.add(match.bylaw)
      }
    }
  }
  console.log(
    review.cases.filter((item) => item.cohort === 'held-out').length +
      ' held-out cases, ' +
      decisions +
      ' findings, ' +
      differences +
      ' differences.',
  )
  for (const family of ['principal', 'accessory', 'secondary', 'subdivision']
    .flatMap((scope) => [scope + '.within', scope + '.outside'])
    .concat(['parking', 'density']))
    if (!families.has(family)) problems.push('Missing independent zoning comparison for ' + family)
  if (differences) problems.push('Resolve independent case differences.')
  const missing = Object.keys(c.sources).filter((n) => !covered.has(n))
  if (missing.length) problems.push('No matching professional determination for ' + missing.join(', ') + '.')
}
for (const problem of problems) console.warn('Release hold · ' + problem)
if (problems.length && process.argv.includes('--ready')) process.exitCode = 1
