import { describe, expect, it } from 'vitest'
import { assess } from '../../../packages/legal-rules/engine/evaluate'
import { parsePack, type Fact, type Pack, type Scalar } from '../../../packages/legal-rules/src/contract'
import { decisionTree, routesOf, worthDrawing, type TreeNode } from './decisionTree'

const packs = Object.values(
  import.meta.glob('../../../packages/legal-rules/packs/*.json', { eager: true, import: 'default' }),
).map(parsePack)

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
    .flatMap((p) => {
      const v =
        typeof p.value === 'object' && !Array.isArray(p.value)
          ? pack.parameters.find((x) => x.id === (p.value as { parameter: string }).parameter)!.value
          : p.value
      return Array.isArray(v) ? v : [v]
    })
  if (fact.type === 'number')
    return used
      .flatMap((v) => [Number(v) - 1, Number(v), Number(v) + 1])
      .filter((v) => (fact.min ?? -Infinity) <= v && v <= (fact.max ?? Infinity))
  return used.length ? used : ['text']
}

const nodes = (n: TreeNode): TreeNode[] => (n.kind === 'rule' ? [n] : [n, ...n.edges.flatMap((e) => nodes(e.to))])

describe('decisionTree', () => {
  it.each(packs.map((pack) => ({ release: `${pack.id}@${pack.version}`, pack })))(
    'reaches exactly the rules the evaluator triggers for random answers to $release',
    ({ pack }) => {
      const next = random(pack.rules.length * 7919)
      const optionsByFact = pack.facts.map((fact) => ({ id: fact.id, options: candidates(pack, fact) }))
      for (let trial = 0; trial < 300; trial++) {
        const answers: Record<string, Scalar | null> = {}
        for (const { id, options } of optionsByFact) {
          answers[id] = next() < 0.2 || !options.length ? null : options[Math.floor(next() * options.length)]
        }
        const facts = Object.entries(answers)
          .filter(([, v]) => v !== null)
          .map(([id, value]) => ({ id, value }))
        const report = assess(
          pack.coverage.from,
          [pack],
          [{ format: 'pgmaps-legal-facts/v1', pack: pack.id, version: pack.version, source: 'test', facts }],
        )
        const triggered = report.releases[0].findings.filter((f) => f.status === 'review_required').map((f) => f.rule)
        const tree = decisionTree(pack, answers)
        expect([...new Set(tree.reached)].sort(), `trial ${trial}`).toEqual(triggered.sort())
      }
    },
  )

  it('puts every rule in the tree once per way it can be met', () => {
    for (const pack of packs) {
      const tree = decisionTree(pack, {})
      const leaves = nodes(tree.root).filter((n) => n.kind === 'rule')
      const routes = pack.rules.reduce(
        (sum, r) => sum + new Set(routesOf(pack, r).map((x) => JSON.stringify(x))).size,
        0,
      )
      expect(leaves.length, pack.id).toBe(routes)
    }
  })

  it('shares a question several rules ask first, and stops the lit route at an unanswered one', () => {
    const pack = packs.find((p) => p.id === 'bc.crown-grazing')!
    const ada = pack.rules.filter((r) => r.id.startsWith('ada-sra')).map((r) => r.id)
    const tree = decisionTree(pack, { 'ada-sra-applicable': true }, ada)
    expect(tree.root.kind).toBe('question')
    if (tree.root.kind !== 'question') return
    expect(tree.root.fact.id).toBe('ada-sra-applicable')
    expect(tree.root.edges.map((e) => e.label)).toEqual(['Yes'])
    expect(tree.waiting).toContain('ada-sra-excluded')
    expect(tree.reached).toEqual([])
  })

  it('marks the route suggestions would take, apart from the answers, and never in their place', () => {
    for (const pack of packs) {
      const next = random(pack.rules.length * 104729)
      for (let trial = 0; trial < 40; trial++) {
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
        const plain = decisionTree(pack, answers)
        const tree = decisionTree(pack, answers, undefined, suggested)
        const name = `${pack.id}@${pack.version} trial ${trial}`
        expect([...tree.lit], name).toEqual([...plain.lit])
        expect(tree.reached, name).toEqual(plain.reached)
        expect(tree.waiting, name).toEqual(plain.waiting)
        // As if every suggestion on an unanswered question had been used.
        const merged = { ...answers }
        for (const [id, v] of Object.entries(suggested)) if (merged[id] === null || !(id in merged)) merged[id] = v
        const used = decisionTree(pack, merged)
        expect([...tree.lit, ...tree.suggestedLit].sort(), name).toEqual([...used.lit].sort())
        expect([...tree.reached, ...tree.suggestedReached].sort(), name).toEqual([...used.reached].sort())
        for (const id of tree.suggestedLit) expect(tree.lit.has(id), name).toBe(false)
      }
    }
  }, 20_000)

  it('offers a drawing only where answers lead more than one way', () => {
    const latest = (id: string) => packs.filter((p) => p.id === id).at(-1)!
    // One question before one rule says nothing its own words do not.
    const crossings = latest('bc.block-crossings')
    expect(crossings.rules.some((r) => worthDrawing(crossings, [r.id]))).toBe(false)
    const drawn = packs.filter((p) =>
      worthDrawing(
        p,
        p.rules.map((r) => r.id),
      ),
    )
    expect(drawn.length).toBeGreaterThan(0)
    for (const pack of drawn) {
      const asked = new Set<string>()
      let split = false
      const walk = (n: TreeNode) => {
        if (n.kind === 'rule') return
        if (n.kind === 'question') {
          asked.add(n.fact.id)
          split ||= n.edges.length > 1
        }
        n.edges.forEach((e) => walk(e.to))
      }
      walk(decisionTree(pack, {}).root)
      expect(asked.size, pack.id).toBeGreaterThanOrEqual(3)
      expect(split, pack.id).toBe(true)
    }
  })
})
