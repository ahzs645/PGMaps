import { describe, expect, it } from 'vitest'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { type Claim, type FactSet, type Scalar } from '../../../../packages/legal-rules/src/contract'
import { readPacks } from '../../../../scripts/legal-rules/read-packs'
import { carryAnswers } from './releaseHistory'
import { openFacts } from './questions'
import { canUseExceptionSignal, sizeEvidence } from './sizeExceptionEvidence'

const packs = readPacks().filter((p) => p.id === 'bc.fppr')
const current = packs.find((p) => p.version === '1.5.0')!
const old = packs.find((p) => p.version === '1.4.0')!
const date = '2026-11-17'
for (const [region, limit] of [
  ['Omineca', 60],
  ['Kootenay Boundary', 40],
] as const) {
  const rule = 'limit-' + limit
  const base = { applicable: true, holder: true, minor: false, region, nar: limit + 1 }
  const input = (facts: Record<string, Scalar>, claim?: Claim): FactSet => ({
    format: 'pgmaps-legal-facts/v1',
    pack: current.id,
    version: current.version,
    source: 'Invented test',
    facts: Object.entries({ ...base, ...facts }).map(([id, value]) => ({ id, value })),
    claims: claim ? [claim] : [],
  })
  const run = (facts: Record<string, Scalar>, exception?: string, decision?: Claim['decision']) =>
    assess(
      date,
      [current],
      [input(facts, exception ? { rule, exception, decision } : undefined)],
    ).releases[0].findings.find((f) => f.rule === rule)!
  const status = (standing: string) => ({ status: 'review_required', exception: { standing } })
  describe(rule, () => {
    it('never assigns a claim or asks its questions without a selection', () => {
      expect(run({ nar: limit }, 'salvage').status).toBe('condition_not_triggered')
      expect(run({ 'size-salvage': true, 'size-after': true })).not.toHaveProperty('exception')
      expect(openFacts(run({}))).toEqual([])
    })
    for (const [ex, needed] of Object.entries({
      salvage: ['size-salvage'],
      sanitation: ['size-sanitation'],
      'natural-design': ['size-design-structure', 'size-design-time', 'size-design-space'],
    }))
      it(ex + ' needs its own evidence and the shared post-harvest fact', () => {
        const facts = Object.fromEntries(needed.map((id) => [id, true]))
        expect(openFacts(run(facts, ex))).toEqual(['size-after'])
        expect(run(facts, ex)).toMatchObject(status('unanswered'))
        expect(run({ ...facts, 'size-after': false }, ex)).toMatchObject(status('not_supported'))
        expect(run({ ...facts, 'size-after': true }, ex)).toMatchObject(status('relied_on'))
        for (const id of needed)
          expect(run({ ...facts, [id]: false, 'size-after': true }, ex)).toMatchObject(status('not_supported'))
      })
    it('keeps approvals specific to the plan and the review date', () => {
      const approval = { by: 'Minister', date }
      const submitted = { 'size-fsp-landscape': true }
      for (const applicant of ['size-fsp-holder', 'size-fsp-manager']) {
        const facts = { ...submitted, [applicant]: true }
        expect(run(facts, 'fsp-result')).toMatchObject(status('pending'))
        expect(run(facts, 'fsp-result', { ...approval, date: '2026-11-18' })).toMatchObject(status('pending'))
        expect(run(facts, 'fsp-result', approval)).toMatchObject(status('decided'))
        expect(run(facts, 'fop-exemption', approval)).toMatchObject(status('unanswered'))
      }
      const fop = { 'size-fop-holder': true, 'size-fop-measure': true, 'size-fop-effective': true }
      expect(run(fop, 'fop-exemption')).toMatchObject(status('pending'))
      expect(run(fop, 'fop-exemption', approval)).toMatchObject(status('decided'))
      expect(run({ ...fop, 'size-fop-effective': false }, 'fop-exemption', approval)).toMatchObject(
        status('not_supported'),
      )
      expect(run({ 'size-fsp-landscape': false }, 'fsp-result', approval)).toMatchObject(status('not_supported'))
    })
    it('preserves prior evidence without translating an older claim', () => {
      const set = { ...input({}, { rule, exception: 'salvage-or-natural' }), version: old.version }
      const moved = carryAnswers({ date, selected: ['bc.fppr@1.5.0'], sets: { 'bc.fppr@1.4.0': set } }, old, current)
      expect(moved.sets['bc.fppr@1.4.0']).toEqual(set)
      expect(moved.sets['bc.fppr@1.5.0'].facts).toEqual(set.facts)
      expect(moved.sets['bc.fppr@1.5.0'].claims).toBeUndefined()
      const signal = { pack: 'bc.fppr', exception: 'salvage-or-natural', record: 'test', text: 'salvage flag' }
      const options = current.rules.find((r) => r.id === rule)!.exceptions!
      expect(sizeEvidence(signal, options)).toEqual({ ...signal, exception: 'salvage', evidenceOnly: true })
      expect(sizeEvidence(signal, old.rules.find((r) => r.id === rule)!.exceptions!)).toBe(signal)
      expect(canUseExceptionSignal(rule, 'salvage', 'natural-design')).toBe(false)
      expect(canUseExceptionSignal(rule, 'salvage', 'salvage')).toBe(true)
    })
  })
}
