import { describe, expect, it } from 'vitest'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import dated from '../../../../packages/legal-rules/packs/bc-fppr-planning-1.3.20140630.json'
import { parsePack, type Claim, type Scalar } from '../../../../packages/legal-rules/src/contract'
import { canUseExceptionSignal, isCombinedSizeException, SIZE_EXCEPTION_CAUTION } from './sizeExceptionEvidence'

const pack = parsePack(dated)
function finding(date: string, rule: string, answers: Record<string, Scalar>, claim?: Claim) {
  return assess(
    date,
    [pack],
    [
      {
        format: 'pgmaps-legal-facts/v1',
        pack: pack.id,
        version: pack.version,
        source: 'Public-case-based regression, not a compliance determination',
        facts: Object.entries(answers).map(([id, value]) => ({ id, value })),
        ...(claim ? { claims: [claim] } : {}),
      },
    ],
  ).releases[0].findings.find((f) => f.rule === rule)!
}

describe('public cutblock-size evidence pathways', () => {
  it('Dry Creek: a timber record cannot create or switch to a claim for the combined §64(2) exception', () => {
    for (const rule of ['limit-40', 'limit-60']) {
      expect(canUseExceptionSignal(rule, 'salvage-or-natural')).toBe(false)
      expect(canUseExceptionSignal(rule, 'salvage-or-natural', 'fsp-result')).toBe(false)
      expect(canUseExceptionSignal(rule, 'salvage-or-natural', 'salvage-or-natural')).toBe(true)
    }
    expect(canUseExceptionSignal('site-plan', 'fppr-33-cutblock')).toBe(true)
    expect(SIZE_EXCEPTION_CAUTION).toContain('spatial and temporal distribution')
    expect(SIZE_EXCEPTION_CAUTION).toContain('post-harvest structure')
    expect(SIZE_EXCEPTION_CAUTION).toContain('does not test those conditions')
  })

  it('Dry Creek: the recorded start falls outside coverage; a completion-date sensitivity run cannot clear the finding', () => {
    const claim: Claim = {
      rule: 'limit-40',
      exception: 'salvage-or-natural',
      rationale: 'Board found stand-level design support but could not establish landscape-level emulation.',
    }
    // 362.9 ha is a sum of two mapped standards-unit NET_AREA fields, used here as a
    // sensitivity input only. The operative site-plan NAR was not verified.
    const facts = { applicable: true, holder: true, minor: false, region: 'Kootenay Boundary', nar: 362.9 }
    expect(finding('2013-06-24', 'limit-40', facts, claim).status).toBe('outside_source_window')
    expect(finding('2014-09-17', 'limit-40', facts).status).toBe('review_required')
    const manual = finding('2014-09-17', 'limit-40', facts, claim)
    expect(manual).toMatchObject({ status: 'review_required', exception: { id: claim.exception } })
    expect(isCombinedSizeException(manual.rule, claim.exception)).toBe(true)
  })

  it('Lhtako Dene: a landscape-level FSP strategy is distinct from salvage and requires a dated decision record', () => {
    // The Board recorded the approved strategy; NAR (75 ha), the date used for the
    // review, and the test decision date are invented to exercise the existing route.
    const facts = { applicable: true, holder: true, minor: false, region: 'Cariboo', nar: 75 }
    const claim: Claim = { rule: 'limit-60', exception: 'fsp-result' }
    const decision = { by: 'Recorded plan approval (test)', date: '2017-06-01' }
    expect(finding('2017-07-01', 'limit-60', facts, claim)).toMatchObject({
      status: 'review_required',
      exception: { id: 'fsp-result', standing: 'pending' },
    })
    expect(finding('2017-07-01', 'limit-60', facts, { ...claim, decision })).toMatchObject({
      status: 'review_required',
      exception: { id: 'fsp-result', standing: 'decided' },
    })
  })
})
