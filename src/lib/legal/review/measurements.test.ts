import { describe, expect, it } from 'vitest'
import { releaseKey } from '../../../../packages/legal-rules/src/contract'
import { defaults } from '../library'
import { boundOutputs, measured, measuredFacts, operationOutputs, withheld } from './measurements'

describe('measurements handed to a review', () => {
  it('lists every described operation output with its type and unit', () => {
    const outputs = operationOutputs()
    expect(outputs).toContainEqual({
      operation: 'mapped-riparian-overlap-v1',
      output: 'overlap-ha',
      type: 'number',
      unit: 'ha',
    })
    expect(outputs).toContainEqual({ operation: 'pg-2005-buffer-v1', output: 'patch-class-away', type: 'boolean' })
  })

  it('refuses an output nobody describes, or a value of the wrong type', () => {
    expect(() => measured('nope-v1', 'x', 1, 'e')).toThrow(/No operation/)
    expect(() => measured('mapped-riparian-overlap-v1', 'overlap-ha', true, 'e')).toThrow(/is a number/)
    expect(() => measured('mapped-riparian-overlap-v1', 'overlap-ha', Number.NaN, 'e')).toThrow(/not finite/)
    expect(() => withheld('nope-v1', 'x', 'why')).toThrow(/No operation/)
  })

  it('a withheld figure leaves the bound fact unknown, with the reason as its evidence', () => {
    const pack = defaults.find((p) => releaseKey(p) === 'bc.pgtsa.biodiversity@1.3.0')!
    const facts = measuredFacts(pack, [withheld('pg-2005-buffer-v1', 'distance-growth', 'No run for this interval.')])
    expect(facts).toContainEqual({ id: 'patch-distance-growth', value: null, evidence: 'No run for this interval.' })
    const given = measuredFacts(pack, [measured('pg-2005-buffer-v1', 'distance-growth', 2.5, 'Run 3')])
    expect(given).toContainEqual({ id: 'patch-distance-growth', value: 2.5, evidence: 'Run 3' })
  })

  it('every binding in every shipped release names a described output of the same type and unit', () => {
    const outputs = operationOutputs()
    for (const b of boundOutputs(defaults)) {
      const pack = defaults.find((p) => p.id === b.pack && p.spatialBindings?.some((x) => x.fact === b.fact))!
      const fact = pack.facts.find((f) => f.id === b.fact)!
      const out = outputs.find((o) => o.operation === b.operation && o.output === b.output)
      expect(out, `${b.pack} ${b.fact}`).toBeDefined()
      expect(out!.type).toBe(fact.type)
      expect(out!.unit).toBe(fact.unit)
    }
  })
})
