import { describe, expect, it } from 'vitest'
import { assess } from '../../../packages/legal-rules/engine/evaluate'
import { operand, parsePack, type Fact, type Pack, type Scalar } from '../../../packages/legal-rules/src/contract'
import { decisionSpine, worthDrawing } from './decisionSpine'
import { openFacts, ruleReach } from './review/questions'

const packs = Object.values(
  import.meta.glob('../../../packages/legal-rules/packs/*.json', { eager: true, import: 'default' }),
).map(parsePack)
const latest = (id: string) => packs.filter((p) => p.id === id).at(-1)!

/** A small deterministic generator, so a failure names a case that can be run again. */
function random(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

/** Values a rule compares against, so random answers land on both sides of each condition. */
function candidates(pack: Pack, fact: Fact): Scalar[] {
  if (fact.type === 'boolean') return [true, false]
  if (fact.type === 'choice') return fact.choices!
  const used = pack.rules
    .flatMap((r) => [...(r.scope ?? []), ...r.when].flat())
    .filter((p) => p.fact === fact.id)
    .flatMap((p) => operand(pack, p))
  if (fact.type === 'number')
    return used
      .flatMap((v) => [Number(v) - 1, Number(v), Number(v) + 1])
      .filter((v) => (fact.min ?? -Infinity) <= v && v <= (fact.max ?? Infinity))
  return used.length ? used : ['text']
}

const evaluate = (pack: Pack, answers: Record<string, Scalar | null>) =>
  assess(
    pack.coverage.from,
    [pack],
    [
      {
        format: 'pgmaps-legal-facts/v1',
        pack: pack.id,
        version: pack.version,
        source: 'test',
        facts: Object.entries(answers).flatMap(([id, value]) => (value === null ? [] : [{ id, value }])),
      },
    ],
  ).releases[0].findings
const having = (findings: ReturnType<typeof evaluate>, status: string) =>
  findings
    .filter((f) => f.status === status)
    .map((f) => f.rule)
    .sort()

describe('decisionSpine', () => {
  it.each(packs.map((pack) => ({ release: `${pack.id}@${pack.version}`, pack })))(
    'stands where the evaluator does for random answers to $release',
    ({ pack }) => {
      const next = random(pack.rules.length * 7919)
      const reach = ruleReach(pack)
      const optionsByFact = pack.facts.map((fact) => ({ id: fact.id, options: candidates(pack, fact) }))
      for (let trial = 0; trial < 120; trial++) {
        const missing = [0.05, 0.2, 0.6][trial % 3]
        const answers: Record<string, Scalar | null> = {}
        for (const { id, options } of optionsByFact)
          answers[id] = next() < missing || !options.length ? null : options[Math.floor(next() * options.length)]
        const findings = evaluate(pack, answers)
        const spine = decisionSpine(pack, answers)
        const name = `trial ${trial}`
        expect(spine.raised.map((r) => r.id).sort(), name).toEqual(having(findings, 'review_required'))
        expect(spine.waiting, name).toBe(having(findings, 'missing_evidence').length)
        expect(spine.raised.length + spine.waiting + spine.settled, name).toBe(pack.rules.length)
        // It stops at a question the review asks, and only when the review asks one.
        const asked = new Set(findings.flatMap((f) => openFacts(f, reach)))
        if (spine.stop) expect(asked.has(spine.stop.fact.id), name).toBe(true)
        else expect(asked.size, name).toBe(0)
        // Each answer it offers there raises what it says.
        for (const lead of spine.stop?.leads ?? [])
          for (const v of lead.values.slice(0, 2)) {
            if (v === '\0') continue
            const then = having(evaluate(pack, { ...answers, [spine.stop!.fact.id]: v }), 'review_required')
            expect([...spine.raised, ...lead.raises].map((r) => r.id).sort(), `${name} ${lead.label}`).toEqual(then)
          }
      }
    },
    30_000,
  )

  it('goes on past a suggestion without counting it as an answer', () => {
    for (const pack of packs) {
      const next = random(pack.rules.length * 104729)
      for (let trial = 0; trial < 20; trial++) {
        const answers: Record<string, Scalar | null> = {}
        const suggested: Record<string, Scalar> = {}
        for (const fact of pack.facts) {
          const options = candidates(pack, fact)
          if (!options.length) continue
          const pick = () => options[Math.floor(next() * options.length)]
          answers[fact.id] = next() < 0.5 ? null : pick()
          // Some suggestions fall on answered questions, where the answer must win.
          if (next() < 0.6) suggested[fact.id] = pick()
        }
        const plain = decisionSpine(pack, answers)
        const spine = decisionSpine(pack, answers, undefined, suggested)
        const name = `${pack.id}@${pack.version} trial ${trial}`
        expect(spine.raised, name).toEqual(plain.raised)
        expect([spine.waiting, spine.settled], name).toEqual([plain.waiting, plain.settled])
        expect(
          spine.steps.filter((s) => !s.ahead).map((s) => s.fact.id),
          name,
        ).toEqual(plain.steps.map((s) => s.fact.id))
        const merged = { ...answers }
        for (const [id, v] of Object.entries(suggested)) merged[id] ??= v
        expect([...spine.raised, ...spine.wouldRaise].map((r) => r.id).sort(), name).toEqual(
          having(evaluate(pack, merged), 'review_required'),
        )
      }
    }
  }, 30_000)

  it('reads a figure as the ranges its rules tell apart', () => {
    const fppr = latest('bc.fppr')
    const spine = decisionSpine(fppr, { applicable: true, holder: true, minor: false, region: 'Omineca', nar: 63 }, [
      'limit-60',
    ])
    const step = spine.steps.find((s) => s.fact.id === 'nar')!
    expect(step.taken.label).toBe('More than 60 ha')
    expect(step.others.map((o) => o.label)).toEqual(['60 ha or less'])
    expect(step.raises.map((r) => r.id)).toEqual(['limit-60'])
    expect(spine.stop).toBeNull()
  })

  it('offers a drawing only for three questions or more', () => {
    const crossings = latest('bc.block-crossings')
    expect(crossings.rules.some((r) => worthDrawing(crossings, [r.id]))).toBe(false)
    expect(worthDrawing(latest('bc.fppr'), ['limit-60'])).toBe(true)
  })
})
