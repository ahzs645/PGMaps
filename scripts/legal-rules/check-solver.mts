/**
 * Asks a solver the whole-pack questions `src/lib/legal/solverChecks.ts` writes, for every release
 * in packages/legal-rules/packs, and prints the answers that need a reading.
 *
 *   npx tsx scripts/legal-rules/check-solver.mts                 # constant triggers, ineffective facts, dead or swallowing exceptions
 *   npx tsx scripts/legal-rules/check-solver.mts --changes       # also each rule a release changed, with a case that flips
 *   npx tsx scripts/legal-rules/check-solver.mts --emit DIR      # also write every query as DIR/<key>.smt2
 *   npx tsx scripts/legal-rules/check-solver.mts --json FILE     # all answers, with witnesses
 *   npx tsx scripts/legal-rules/check-solver.mts --axeyum BIN    # also re-decide every query with Axeyum's
 *                                                                 # rules_check and compare (see docs/bc-law-lean-pipeline.md)
 *
 * z3 decides here. The .smt2 files are plain QF_LRA, so a proof-producing solver can re-check them:
 * Axeyum's `rules_check` example replays a sat model and checks an unsat certificate.
 * Exit 1 when a fault is found that `catalogue/solver-readings.json` does not record.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { readPacks } from './read-packs'
import {
  changeQueries,
  checkAnswers,
  releaseChains,
  releaseQueries,
  type SolverQuery,
} from '../../src/lib/legal/solverChecks'
import { replayWitnesses } from './replay-witnesses'
import { decide, type Answer } from './z3-decide'

const root = new URL('../../packages/legal-rules/', import.meta.url).pathname
const arg = (flag: string) => {
  const i = process.argv.indexOf(flag)
  return i < 0 ? undefined : process.argv[i + 1]
}
const packs = readPacks()

const queries: SolverQuery[] = packs.flatMap(releaseQueries)
const wantChanges = process.argv.includes('--changes')
if (wantChanges)
  for (const chain of releaseChains(packs))
    for (let i = 1; i < chain.length; i++) queries.push(...changeQueries(chain[i - 1], chain[i]))

const answers = await decide(queries)
for (const a of answers) if (a.answer === 'unknown') console.error(`${a.key}: z3 did not decide`)

const fileOf = (q: SolverQuery) => q.key.replace(/[^\w.@-]+/g, '_') + '.smt2'
const axeyum = arg('--axeyum')
const dir = arg('--emit') ?? (axeyum ? mkdtempSync(join(tmpdir(), 'pgmaps-smt2-')) : undefined)
if (dir) {
  mkdirSync(dir, { recursive: true })
  for (const q of queries) writeFileSync(join(dir, fileOf(q)), q.smt)
}
if (axeyum && dir) {
  // rules_check prints "<file>: <verdict>  evidence=<kind>  certified=<bool>  rechecked=<bool>" per file.
  const lines: string[] = []
  const files = queries.map(fileOf)
  for (let i = 0; i < files.length; i += 200)
    lines.push(
      ...execFileSync(axeyum, files.slice(i, i + 200), { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n'),
    )
  const got = new Map<string, { verdict: string; evidence: string; rechecked: boolean }>()
  for (const l of lines) {
    const m = l.match(/^(\S+\.smt2): (\w+)\s+evidence=(\S+)\s+certified=\S+\s+rechecked=(\S+)/)
    if (m) got.set(m[1], { verdict: m[2], evidence: m[3], rechecked: m[4] === 'true' })
  }
  const differ = answers.filter((a) => got.get(fileOf(a))?.verdict !== a.answer)
  const unchecked = answers.filter((a) => !got.get(fileOf(a))?.rechecked)
  const kinds = new Map<string, number>()
  for (const v of got.values()) kinds.set(v.evidence, (kinds.get(v.evidence) ?? 0) + 1)
  console.log(
    `Axeyum: ${got.size} of ${answers.length} decided, ${differ.length} disagree with z3, ` +
      `${answers.length - unchecked.length} with evidence re-checked (${[...kinds].map(([k, n]) => `${n} ${k}`).join(', ')}).`,
  )
  for (const a of differ)
    console.log(`  disagree: ${a.key}: z3 ${a.answer}, Axeyum ${got.get(fileOf(a))?.verdict ?? 'no answer'}`)
  if (differ.length) process.exitCode = 1
}
const json = arg('--json')
if (json)
  writeFileSync(
    json,
    JSON.stringify(
      answers.map(({ smt: _smt, symbols: _s, ...a }) => a),
      null,
      2,
    ) + '\n',
  )

const readingsPath = join(root, 'catalogue/solver-readings.json')
const readings: { key: string; status: string; note: string }[] = existsSync(readingsPath)
  ? JSON.parse(readFileSync(readingsPath, 'utf8')).readings
  : []
const { faults, exceptionOnly, triggerOnly } = checkAnswers(answers)
const replay = replayWitnesses(packs, answers)
const unknown = answers.filter((a) => a.answer === 'unknown')
const changed = answers.filter((a) => a.question === 'changed' && a.answer === 'sat')
const count = (q: string) => answers.filter((a) => a.question === q).length
console.log(
  `${answers.length} queries over ${packs.length} releases: ${count('fires')} rules, ${count('quiet')} negative cases, ` +
    `${count('sensitive')} input checks, ${count('supportable')} exceptions with conditions` +
    (wantChanges ? `, ${count('changed')} cross-release comparisons` : '') +
    `.\n${faults.length} faults, ${unknown.length} unknown${wantChanges ? `, ${changed.length} flips on shared valid inputs` : ''}.`,
)
const say = {
  fires: 'The rule can never raise a finding: no answered case meets its scope and conditions.',
  quiet: 'The rule raises a finding on every fully answered case.',
  sensitive: 'Changing only this fact cannot flip the tested outcome.',
  supportable: 'The exception can never hold while the rule fires: a claim of it is always "not supported".',
  swallowed: 'The by-law exception holds in every case the rule fires: the rule never needs a reviewer.',
  changed: '',
}
console.log(`${exceptionOnly.length} trigger inputs affect only a claimed exception on fully answered cases.`)
for (const a of exceptionOnly) console.log(`  ${a.key}`)
console.log(`${triggerOnly.length} exception inputs affect the trigger but cannot change the claim while it fires.`)
for (const a of triggerOnly) console.log(`  ${a.key}`)
console.log(
  `Runtime replay: ${replay.complete} complete, ${replay.withheld} with one fact withheld, ${replay.mismatches.length} disagreements.`,
)
for (const message of replay.mismatches) console.error(message)
// One line per fault, not per release that repeats it.
const seen = new Map<string, Answer[]>()
for (const f of faults) {
  const k = `${f.pack}:${f.rule}${f.exception ? ':' + f.exception : ''}:${f.question}${f.fact ? ':' + f.fact : ''}`
  seen.set(k, [...(seen.get(k) ?? []), f])
}
for (const [k, list] of seen) {
  const r = readings.find((x) => x.key === k)
  console.log(
    `\n  ${k}${r ? `  [${r.status}]` : ''}\n    ${say[list[0].question]}\n    ${list[0].provisions.join('; ')}\n    Releases: ${list.map((f) => f.version).join(', ')}`,
  )
}
for (const u of unknown) console.log(`\n  unknown: ${u.key}`)
if (wantChanges) {
  for (const a of answers)
    if (a.question === 'changed' && a.answer === 'unsat')
      console.log(`  ${a.key} vs ${a.previous}: no flip on shared valid inputs`)
  for (const c of changed)
    console.log(
      `\n  ${c.pack} ${c.previous} → ${c.version}: ${c.rule}\n    A case that flips: ${JSON.stringify(c.witness)}`,
    )
}
const unrecorded = [...seen.keys()].filter((k) => !readings.some((r) => r.key === k))
process.exit(unrecorded.length || unknown.length || replay.mismatches.length || process.exitCode ? 1 : 0)
