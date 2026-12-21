import { assess } from '../../packages/legal-rules/engine/evaluate'
import { releaseKey, type Pack, type Scalar } from '../../packages/legal-rules/src/contract'
import { releaseWindow } from '../../packages/legal-rules/src/releaseWindow'
import { alternativeFact } from '../../src/lib/legal/solverChecks'
import type { Answer } from './z3-decide'

function outcome(p: Pack, a: Answer, facts: Record<string, Scalar>) {
  const report = assess(
    releaseWindow(p).from,
    [p],
    [
      {
        format: 'pgmaps-legal-facts/v1',
        pack: p.id,
        version: p.version,
        source: 'Solver witness',
        facts: Object.entries(facts).map(([id, value]) => ({ id, value })),
        claims: a.exception ? [{ rule: a.rule, exception: a.exception }] : [],
      },
    ],
  )
  const finding = report.releases[0].findings.find((f) => f.rule === a.rule)
  if (!finding) throw Error(`Missing rule for ${a.key}`)
  if (finding.status === 'outside_scope' || finding.status === 'condition_not_triggered') return 'quiet'
  if (finding.status === 'review_required' && a.exception) return finding.exception?.standing
  return finding.status
}

/**
 * Replay the solver's fully answered examples through the production evaluator. For every pair
 * differing in one answer, remove just that answer too. Both completions are possible, so the
 * reviewer must see missing evidence (or an unanswered claim). No generated case enters storage.
 */
export function replayWitnesses(packs: Pack[], answers: Answer[]) {
  const byRelease = new Map(packs.map((p) => [releaseKey(p), p]))
  const mismatches: string[] = []
  let complete = 0
  let withheld = 0
  for (const a of answers) {
    if (a.answer !== 'sat') continue
    const p = byRelease.get(`${a.pack}@${a.version}`)
    if (!p || !a.witness) throw Error(`Missing release or witness for ${a.key}`)
    const values = { ...a.witness }
    if (a.question === 'changed') {
      const previous = byRelease.get(`${a.pack}@${a.previous}`)
      if (!previous) throw Error(`Missing earlier release for ${a.key}`)
      // An input introduced by one release is only sent to that release. Shared values must
      // pass both fact validators. This tests the formulas, never transfer of a reviewer's answers.
      const pair = [previous, p].map((pack) =>
        outcome(
          pack,
          a,
          Object.fromEntries(Object.entries(values).filter(([id]) => pack.facts.some((f) => f.id === id))),
        ),
      )
      complete += 2
      if (!pair.includes('quiet') || !pair.includes('review_required'))
        mismatches.push(`${a.key}: expected a flip, got ${pair.join(' and ')}`)
      continue
    }
    const other = a.fact && alternativeFact(a.fact)
    const changed = other ? values[other] : undefined
    if (other) delete values[other]
    const rule = p.rules.find((r) => r.id === a.rule)!
    const shared = [...(rule.scope ?? []), ...rule.when].some((group) => group.some((c) => c.fact === a.fact))

    const check = (facts: Record<string, Scalar>, expected: string, partial = false) => {
      if (partial) withheld++
      else complete++
      const actual = outcome(p, a, facts)
      // A shared fact can leave the trigger open before the claim itself can be assessed.
      if (partial && a.exception && shared && actual === 'missing_evidence') return
      if (actual !== expected) mismatches.push(`${a.key}: expected ${expected}, got ${actual}`)
    }
    const exception = rule.exceptions?.find((x) => x.id === a.exception)
    const supported = exception?.kind === 'decision' ? 'pending' : exception?.when ? 'supported' : 'proposed'
    check(
      values,
      a.question === 'quiet'
        ? 'quiet'
        : a.question === 'swallowed'
          ? 'not_supported'
          : a.exception
            ? supported
            : 'review_required',
    )
    if (a.question === 'sensitive') {
      if (!a.fact || changed === undefined || values[a.fact] === undefined) throw Error(`Incomplete pair for ${a.key}`)
      check({ ...values, [a.fact]: changed }, a.exception ? 'not_supported' : 'quiet')
      delete values[a.fact]
      check(values, a.exception ? 'unanswered' : 'missing_evidence', true)
    }
  }
  return { complete, withheld, mismatches }
}
