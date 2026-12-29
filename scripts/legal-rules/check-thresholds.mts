/**
 * Checks where every pack threshold puts its boundary value against the words the law prints around
 * that number, and every size-class table for gaps and overlaps (`src/lib/legal/thresholds.ts`).
 * Prints what needs a reading and what is still open in `catalogue/threshold-readings.json`.
 *
 *   npx tsx scripts/legal-rules/check-thresholds.mts           # report; exit 1 on anything unrecorded
 *   npx tsx scripts/legal-rules/check-thresholds.mts --seed    # record each new one as `open`
 *   npx tsx scripts/legal-rules/check-thresholds.mts --findings out.json   # also write a legalkit-findings/v1 report
 *
 * `--seed` only adds `open` entries and drops entries nothing raises any more. It never marks a
 * reading `read`: that is a reviewer's edit, with the reading, who read it and when.
 */
import { writeFileSync } from 'node:fs'
import { encodeFindingsReport } from '@ahzs645/legalkit/rules'
import { thresholdFindingsReport } from '../../src/lib/legal/thresholdFindings'
import process from 'node:process'
import {
  classProblemKey,
  compareReadings,
  findingKey,
  parseKey,
  judge,
  thresholdKey,
  thresholdTreatment,
  thresholdUses,
  type ThresholdVerdict,
} from '../../src/lib/legal/thresholds'
import { loadThresholdInputs, READINGS_PATH } from './threshold-texts'

const { packs, textFor, classTables, readings } = loadThresholdInputs()
const verdicts = packs.flatMap((p) => thresholdUses(p)).map((u) => judge(u, textFor(u)))
// One line per threshold and finding, whichever release raised it first.
const byKey = new Map<string, ThresholdVerdict>()
for (const v of verdicts) if (!byKey.has(findingKey(v))) byKey.set(findingKey(v), v)
const distinct = [...byKey.values()]
const raised = distinct.filter((v) => !v.agrees)

if (process.argv.includes('--seed')) {
  const raisedKeys = new Set(raised.map(findingKey))
  const readingKey = (r: (typeof readings.thresholds)[number]) =>
    findingKey({ ...parseKey(r.key), placement: r.rule, printed: r.words })
  const kept = readings.thresholds.filter((r) => raisedKeys.has(readingKey(r)))
  for (const v of raised)
    if (!kept.some((r) => readingKey(r) === findingKey(v)))
      kept.push({
        key: thresholdKey(v),
        rule: v.placement,
        words: v.printed,
        status: 'open',
        note: `${v.reason} First raised by ${v.pack} ${v.version}.`,
      })
  const tableKeys = new Map(
    classTables.flatMap((t) => t.problems.map((p) => [classProblemKey(t.table, p), p] as const)),
  )
  const tables = readings.classTables.filter((r) => tableKeys.has(r.key))
  for (const [key, p] of tableKeys)
    if (!tables.some((r) => r.key === key))
      tables.push({
        key,
        status: 'open',
        note: `A ${p.kind} between ${p.between[0]} and ${p.between[1]}: ${p.fromIncluded ? '[' : '('}${p.from}, ${p.to}${p.toIncluded ? ']' : ')'} belongs to ${p.kind === 'gap' ? 'neither' : 'both'}.`,
      })
  const sort = <T extends { key: string; rule?: string; words?: string | null }>(xs: T[]) =>
    xs.sort((a, b) => a.key.localeCompare(b.key) || `${a.rule}${a.words}`.localeCompare(`${b.rule}${b.words}`))
  writeFileSync(
    READINGS_PATH,
    JSON.stringify({ ...readings, thresholds: sort(kept), classTables: sort(tables) }, null, 2) + '\n',
  )
  console.log(`Recorded ${kept.length} threshold and ${tables.length} class-table readings.`)
  process.exit(0)
}

const agreeing = distinct.length - raised.length
console.log(
  `${distinct.length} distinct thresholds across ${packs.length} releases: ${agreeing} agree with the printed words, ${raised.length} need a reading.`,
)
const kinds = new Map<string, number>()
for (const v of raised) {
  const kind = v.printed === null ? 'not printed with comparator words' : `rule ${v.placement} / words ${v.printed}`
  kinds.set(kind, (kinds.get(kind) ?? 0) + 1)
}
for (const [k, n] of [...kinds].sort((a, b) => b[1] - a[1])) console.log(`  ${n}  ${k}`)
const open = readings.thresholds.filter((r) => r.status === 'open')
const treatments = [...open, ...readings.classTables.filter((r) => r.status === 'open')].map(thresholdTreatment)
const provisional = treatments.filter((row) => row.level === 'provisional').length
console.log(
  provisional +
    ' provisional readings and ' +
    (treatments.length - provisional) +
    ' unresolved boundaries. All require independent review.',
)
const disagreements = raised.filter((v) => v.printed !== null)
if (disagreements.length) {
  console.log('\nWhere the rule and the printed words disagree:')
  for (const v of disagreements)
    console.log(`  ${thresholdKey(v)} (${v.comparisons.join(', ')})\n    ${v.reason}\n    ${v.phrases.join(' | ')}`)
}
for (const t of classTables)
  for (const p of t.problems)
    console.log(`\nClass table ${t.table}: ${p.kind} between ${p.between.join(' and ')} at ${p.from}–${p.to}`)
console.log(
  `\nOpen readings: ${open.length} thresholds, ${readings.classTables.filter((r) => r.status === 'open').length} class tables.`,
)
if (
  process.argv.includes('--require-reviewed') &&
  (open.length || readings.classTables.some((r) => r.status === 'open'))
) {
  console.error('Independent readings still required. See catalogue/threshold-readings.json.')
  process.exitCode = 1
}
const problems = compareReadings(verdicts, classTables, readings)
if (problems.length) {
  console.log(`\n${problems.length} not recorded in catalogue/threshold-readings.json (run with --seed):`)
  for (const p of problems.slice(0, 40)) console.log('  ' + p)
  process.exit(1)
}

const findingsAt = process.argv.indexOf('--findings')
if (findingsAt > 0) {
  const out = process.argv[findingsAt + 1]
  if (!out) throw Error('--findings needs a file name')
  const report = thresholdFindingsReport(verdicts, packs, readings, readings.classTables)
  writeFileSync(out, encodeFindingsReport(report) + '\n')
  console.log(`\nWrote ${report.entries.length} findings and ${report.issues?.length ?? 0} issues to ${out}.`)
}
