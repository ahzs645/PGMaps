import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parsePack, type Pack } from '../../../packages/legal-rules/src/contract'
import { decide } from '../../../scripts/legal-rules/z3-decide'
import { replayWitnesses } from '../../../scripts/legal-rules/replay-witnesses'
import { changeQueries, checkAnswers, readWitness, real, releaseChains, releaseQueries } from './solverChecks'

const pack = (rules: unknown[], extra: Partial<Record<string, unknown>> = {}): Pack =>
  parsePack({
    format: 'pgmaps-legal-pack/v1',
    id: 'test.pack',
    version: '1.0.0',
    title: 'Test pack',
    description: 'For the solver checks',
    coverage: { from: '2026-01-01', through: '2026-12-31' },
    sources: [{ id: 'reg', title: 'Test Regulation', url: 'https://example.org/reg', asOf: '2026-01-01' }],
    facts: [
      { id: 'area', label: 'Area', type: 'number', unit: 'ha', min: 0 },
      { id: 'notice', label: 'Notice given?', type: 'boolean' },
      { id: 'kind', label: 'Kind', type: 'choice', choices: ['A', 'B', 'C'] },
    ],
    parameters: [{ id: 'limit', value: 50, unit: 'ha' }],
    rules,
    ...extra,
  })

const rule = (id: string, when: unknown, more: Record<string, unknown> = {}) => ({
  id,
  title: id,
  source: 'reg',
  provision: '1',
  when,
  finding: 'A finding.',
  actions: [],
  ...more,
})

const answer = async (p: Pack, key: string) => (await decide(releaseQueries(p))).find((a) => a.key.endsWith(key))!

describe('solver checks', () => {
  it('distinguishes an always-on trigger from an irrelevant fact in an otherwise live rule', async () => {
    const big = { fact: 'area', op: 'gt', value: { parameter: 'limit' } }
    const p = pack([
      rule('always', [[{ fact: 'notice', op: 'in', value: [true, false] }]]),
      rule('redundant', [[big], [big, { fact: 'notice', op: 'eq', value: true }]]),
      rule('bounded', [[{ fact: 'area', op: 'gte', value: 0 }]]),
    ])
    const answers = await decide(releaseQueries(p))
    expect(checkAnswers(answers).faults.map((a) => a.key.split(':').slice(1).join(':'))).toEqual([
      'always:quiet',
      'always:sensitive:notice',
      'redundant:sensitive:notice',
      'bounded:quiet',
      'bounded:sensitive:area',
    ])
    const pair = answers.find((a) => a.key.endsWith('redundant:sensitive:area'))!
    expect(pair.witness?.area).toBeGreaterThan(50)
    expect(pair.witness?.area__other).toBeLessThanOrEqual(50)
    expect(replayWitnesses([p], [pair])).toEqual({ complete: 2, withheld: 1, mismatches: [] })
    const badPair = { ...pair, witness: { ...pair.witness, area__other: 60 } }
    expect(replayWitnesses([p], [badPair]).mismatches).toHaveLength(1)
  })

  it('credits an exception-only fact only for the same rule and release, with both cases in scope', async () => {
    const p = pack([
      rule('duty', [[{ fact: 'notice', op: 'eq', value: true }]], {
        scope: [[{ fact: 'kind', op: 'in', value: ['A', 'B', 'C'] }]],
        exceptions: [
          {
            id: 'replacement',
            label: 'Replacement',
            source: 'reg',
            provision: '2',
            kind: 'by-law',
            when: [[{ fact: 'kind', op: 'eq', value: 'A' }]],
          },
        ],
      }),
    ])
    const answers = await decide(releaseQueries(p))
    const { faults, exceptionOnly } = checkAnswers(answers)
    expect(faults).toEqual([])
    expect(exceptionOnly.map((a) => a.fact)).toEqual(['kind'])
    expect(replayWitnesses([p], answers).mismatches).toEqual([])
    const claim = answers.find((a) => a.question === 'sensitive' && a.exception)!
    expect(checkAnswers([...exceptionOnly, { ...claim, version: '1.0.1' }]).faults).toEqual(exceptionOnly)
    expect(checkAnswers([...exceptionOnly, { ...claim, rule: 'different' }]).faults).toEqual(exceptionOnly)
    expect(checkAnswers([{ ...exceptionOnly[0], answer: 'unknown' as const }, claim]).faults).toHaveLength(1)
  })
  it('keeps the choice labels of each release even when the solver symbols match', async () => {
    const choice = (v: string, label: string) =>
      pack([rule('kind-test', [[{ fact: 'kind', op: 'eq', value: label }]])], {
        version: v,
        facts: [{ id: 'kind', label: 'Kind', type: 'choice', choices: [label, 'Other'] }],
      })
    const releases = [choice('1.0.0', 'A'), choice('1.1.0', 'B')]
    const answers = await decide(releases.flatMap(releaseQueries))
    expect(answers.filter((a) => a.question === 'fires').map((a) => a.witness?.kind)).toEqual(['A', 'B'])
    expect(replayWitnesses(releases, answers).mismatches).toEqual([])
  })

  it('finds a rule that can never fire', async () => {
    const p = pack([
      rule('contradiction', [
        [
          { fact: 'area', op: 'gt', value: { parameter: 'limit' } },
          { fact: 'area', op: 'lt', value: 10 },
        ],
      ]),
      rule('choices', [
        [
          { fact: 'kind', op: 'eq', value: 'A' },
          { fact: 'kind', op: 'in', value: ['B', 'C'] },
        ],
      ]),
      rule('fine', [[{ fact: 'area', op: 'gt', value: { parameter: 'limit' } }]]),
    ])
    expect((await answer(p, 'contradiction:fires')).answer).toBe('unsat')
    expect((await answer(p, 'choices:fires')).answer).toBe('unsat')
    const fine = await answer(p, 'fine:fires')
    expect(fine.answer).toBe('sat')
    expect(fine.witness!.area as number).toBeGreaterThan(50)
  })

  it('respects a fact’s min and max', async () => {
    const p = pack([rule('negative', [[{ fact: 'area', op: 'lt', value: 0 }]])])
    expect((await answer(p, 'negative:fires')).answer).toBe('unsat')
  })

  it('finds an exception that can never hold, and one that swallows its rule', async () => {
    const exception = (id: string, when: unknown) => ({
      id,
      label: id,
      source: 'reg',
      provision: '2',
      kind: 'by-law',
      when,
    })
    const p = pack([
      rule('big', [[{ fact: 'area', op: 'gt', value: 50 }]], {
        exceptions: [
          exception('small', [[{ fact: 'area', op: 'lt', value: 1 }]]),
          exception('always', [[{ fact: 'area', op: 'gt', value: 40 }]]),
          exception('notice', [[{ fact: 'notice', op: 'eq', value: true }]]),
        ],
      }),
    ])
    expect((await answer(p, 'exception:small:supportable')).answer).toBe('unsat')
    expect((await answer(p, 'exception:always:swallowed')).answer).toBe('unsat')
    expect((await answer(p, 'exception:notice:supportable')).answer).toBe('sat')
    expect((await answer(p, 'exception:notice:swallowed')).answer).toBe('sat')
  })

  it('finds the one case a boundary change flips', async () => {
    const before = pack([rule('basal', [[{ fact: 'area', op: 'lte', value: 20 }]])], { version: '1.0.20140630' })
    const after = pack([rule('basal', [[{ fact: 'area', op: 'lt', value: 20 }]])], { version: '1.0.2014063001' })
    const [changed] = await decide(changeQueries(before, after))
    expect(changed.answer).toBe('sat')
    expect(changed.witness).toEqual({ area: 20 })
    expect(replayWitnesses([before, after], [changed])).toEqual({ complete: 2, withheld: 0, mismatches: [] })
    const [same] = await decide(changeQueries(after, pack([rule('basal', [[{ fact: 'area', op: 'lt', value: 20 }]])])))
    expect(same).toBeUndefined() // identical conditions need no query
  })

  it('does not report a change using a retired choice or a value outside either release’s bounds', async () => {
    const before = pack([
      rule('retired', [[{ fact: 'kind', op: 'in', value: ['A', 'B'] }]]),
      rule('bounded', [[{ fact: 'area', op: 'lt', value: 10 }]]),
      rule('changed', [[{ fact: 'kind', op: 'eq', value: 'C' }]]),
    ])
    const after = pack(
      [
        rule('retired', [[{ fact: 'kind', op: 'eq', value: 'B' }]]),
        rule('bounded', [[{ fact: 'area', op: 'lte', value: 9 }]]),
        rule('changed', [[{ fact: 'kind', op: 'eq', value: 'B' }]]),
      ],
      {
        version: '1.1.0',
        facts: [
          { id: 'kind', label: 'Kind', type: 'choice', choices: ['B', 'C'] },
          { id: 'area', label: 'Area', type: 'number', unit: 'ha', max: 9 },
        ],
      },
    )
    const answers = await decide(changeQueries(before, after))
    expect(answers.map((a) => a.answer)).toEqual(['unsat', 'unsat', 'sat'])
    expect(replayWitnesses([before, after], answers)).toEqual({ complete: 2, withheld: 0, mismatches: [] })
    const disjoint = pack([rule('changed', [[{ fact: 'kind', op: 'ne', value: 'D' }]])], {
      version: '1.2.0',
      facts: [{ id: 'kind', label: 'Kind', type: 'choice', choices: ['D', 'E'] }],
    })
    const [none] = await decide(changeQueries(before, disjoint))
    expect(none.answer).toBe('unsat')
  })

  it('orders dated releases by window and keeps them apart from authored ones', () => {
    const v = (version: string, from: string) => pack([], { version, coverage: { from, through: '2026-12-31' } })
    const chains = releaseChains([
      v('1.3.20180101', '2018-01-01'),
      v('1.3.2014063001', '2014-06-30'),
      v('1.3.0', '2026-01-01'),
      v('1.3.20140630', '2014-06-30'),
      v('1.2.0', '2026-01-01'),
    ]).map((c) => c.map((p) => p.version))
    expect(chains).toContainEqual(['1.2.0', '1.3.0'])
    expect(chains).toContainEqual(['1.3.20140630', '1.3.2014063001', '1.3.20180101'])
  })

  it('writes plain SMT-LIB decimals and reads witnesses back', () => {
    expect(real(50)).toBe('50.0')
    expect(real(-2.5)).toBe('(- 2.5)')
    const symbols = [
      { fact: 'area', symbol: 'area', type: 'number' as const },
      { fact: 'kind', symbol: 'kind__c1', choice: 'B', type: 'choice' as const },
      { fact: 'notice', symbol: 'notice', type: 'boolean' as const },
    ]
    expect(readWitness('((area (/ 201.0 4.0)) (kind__c1 true) (notice false))', symbols)).toEqual({
      area: 50.25,
      kind: 'B',
      notice: false,
    })
  })

  it('checks both outcomes and replays complete and incomplete witnesses across the shipped releases', async () => {
    const dir = 'packages/legal-rules/packs/'
    const packs = readdirSync(dir)
      .filter((n) => n.endsWith('.json'))
      .map((n) => parsePack(JSON.parse(readFileSync(dir + n, 'utf8'))))
    const changes = releaseChains(packs).flatMap((chain) =>
      chain.slice(1).flatMap((next, i) => changeQueries(chain[i], next)),
    )
    const answers = await decide([...packs.flatMap(releaseQueries), ...changes])
    const { faults, exceptionOnly, triggerOnly } = checkAnswers(answers)
    expect(faults.map((a) => a.key)).toEqual([])
    expect(new Set(triggerOnly.map((a) => [a.pack, a.rule, a.exception, a.fact].join(':')))).toEqual(
      new Set(['bc.crown-grazing:range-holder-livestock:exclusive-range:range-act-agreement']),
    )
    expect(new Set(exceptionOnly.map((a) => [a.pack, a.rule, a.fact].join(':')))).toEqual(
      new Set(['bc.forest-permits:fsp-results:fsp-standing']),
    )
    const replay = replayWitnesses(packs, answers)
    expect(replay.mismatches).toEqual([])
    expect(replay.withheld).toBe(answers.filter((a) => a.question === 'sensitive' && a.answer === 'sat').length)
  }, 120_000)
})
