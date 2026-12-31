import { describe, expect, it } from 'vitest'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import legacyRelease from '../../../../packages/legal-rules/packs/bc-fppr-planning-1.3.0.json'
import planningRelease from '../../../../packages/legal-rules/packs/bc-fppr-planning-1.4.0.json'
import datedRelease from '../../../../packages/legal-rules/packs/bc-fppr-planning-1.4.20240715.json'
import { parsePack, releaseKey, type Claim, type Scalar } from '../../../../packages/legal-rules/src/contract'
import { setClaim, setFact } from '@/lib/legal/review/caseEdits'
import { openFacts } from '@/lib/legal/review/questions'
import { moveToRelease } from '@/lib/legal/review/releaseHistory'
import type { ReviewCase } from '@/lib/legal/review/reviewCase'
import { newReviewCase } from '@/lib/legal/review/scopes'

const pack = parsePack(planningRelease)
const historical = parsePack(datedRelease)
const old = parsePack(legacyRelease)
const reviewDate = '2026-11-17'
const holder = { applicable: true, holder: true, fibre: false }
const completed = { ...holder, completed: true }
const annual = { ...holder, 'period-ended': true }
const reserve = { ...holder, 'wt-harvest': true, mature: false }
const decision = { by: 'Minister', date: reviewDate, reference: 'Hypothetical decision for the test' }

function testRule(
  rule: string,
  answers: Record<string, Scalar>,
  claim?: Omit<Claim, 'rule'>,
  date = reviewDate,
  selected = pack,
) {
  const release = assess(
    date,
    [selected],
    [
      {
        format: 'pgmaps-legal-facts/v1',
        pack: selected.id,
        version: selected.version,
        source: 'Applicability test',
        facts: Object.entries(answers).map(([id, value]) => ({ id, value })),
        ...(claim ? { claims: [{ rule, ...claim }] } : {}),
      },
    ],
  ).releases[0]
  return release.findings.find((finding) => finding.rule === rule)!
}

describe('FPPR default wildlife tree retention and harvesting', () => {
  it('uses the July 2024 release on the Boundary Creek completion date and asks for credited retention', () => {
    // Boundary Creek, FOM 1894, opening 1807321. The public shape is about 0.5543 ha
    // and the RESULTS reserve record reports 0.6 ha for a 17.4 ha block.
    const boundaryCompletion = '2025-10-31'
    const review = newReviewCase('block', boundaryCompletion, [pack, historical])
    expect(review.selected).toContain(releaseKey(historical))
    expect(review.selected).not.toContain(releaseKey(pack))
    expect(testRule('retention-block', completed, undefined, boundaryCompletion).status).toBe('outside_source_window')
    const block = testRule('retention-block', completed, undefined, boundaryCompletion, historical)
    expect(block.status).toBe('missing_evidence')
    expect(openFacts(block)).toEqual(['retention-block'])
    // Both public measures are below 3.5% if hypothetically credited in full. The FSP version is unknown.
    for (const area of [0.5543, 0.6]) {
      const candidate = { ...completed, 'retention-block': (area / 17.4) * 100 }
      expect(
        testRule('retention-block', candidate, { exception: 'fsp-result' }, boundaryCompletion, historical),
      ).toMatchObject({
        status: 'review_required',
        exception: { standing: 'unanswered' },
      })
    }
  })

  it.each([
    ['retention-block', completed, 3.499, 3.5],
    ['retention-period', annual, 6.999, 7],
  ] as const)('uses the separate statutory threshold for %s without rounding up', (rule, answers, below, at) => {
    expect(testRule(rule, { ...answers, [rule]: below }).status).toBe('review_required')
    expect(testRule(rule, { ...answers, [rule]: at }).status).toBe('condition_not_triggered')
  })

  it('waits for completion, and treats fibre recovery as a §66 exception only', () => {
    expect(testRule('retention-block', { ...holder, completed: false }).status).toBe('outside_scope')
    expect(testRule('retention-period', { ...holder, 'period-ended': false }).status).toBe('outside_scope')
    expect(testRule('retention-block', { ...completed, fibre: true, 'retention-block': 0 }).status).toBe(
      'outside_scope',
    )
    expect(testRule('retention-period', { ...annual, fibre: true, 'retention-period': 0 }).status).toBe('outside_scope')
    expect(testRule('wt-harvest', { ...reserve, fibre: true }).status).toBe('review_required')
    expect(testRule('wt-harvest', { ...reserve, 'wt-harvest': false }).status).toBe('outside_scope')
    expect(testRule('wt-harvest', { ...reserve, mature: true }).status).toBe('condition_not_triggered')
  })
})

describe('FPPR stand-level exception evidence', () => {
  it('checks the approved FSP result and its extent separately from a recorded plan approval', () => {
    const answers = { ...completed, 'retention-block': 3 }
    const claim = { exception: 'fsp-result', decision }
    expect(openFacts(testRule('retention-block', answers))).toEqual([])
    const unconfirmed = testRule('retention-block', answers, claim)
    expect(unconfirmed).toMatchObject({ status: 'review_required', exception: { standing: 'unanswered' } })
    expect(openFacts(unconfirmed)).toEqual(['stand-fsp-activity'])
    // A §12.1 undertaking to follow §§66–67 supplies no §9.1 result or strategy under §12.5.
    expect(testRule('retention-block', { ...answers, 'stand-fsp-activity': false }, claim)).toMatchObject({
      status: 'review_required',
      exception: { standing: 'not_supported' },
    })
    expect(testRule('retention-block', { ...answers, 'stand-fsp-activity': true }, claim)).toMatchObject({
      status: 'review_required',
      exception: { standing: 'decided' },
    })
    expect(testRule('wt-harvest', { ...reserve, 'stand-fsp-activity': true }, claim)).toMatchObject({
      status: 'review_required',
      exception: { standing: 'decided' },
    })
  })

  it.each([
    ['fsp-result', 'stand-fsp-activity', 'stand-fsp-annual-group'],
    ['fop-exemption', 'stand-fop-retention', 'stand-fop-annual-group'],
    ['tenure-exemption', 'stand-tenure-exemption-block', 'stand-tenure-exemption-period'],
  ])('needs group-wide records for the annual %s claim', (exception, blockFact, groupFact) => {
    const answers = { ...annual, 'retention-period': 6, [blockFact]: true }
    const claim = { exception, decision }
    expect(openFacts(testRule('retention-period', answers, claim))).toEqual([groupFact])
    expect(testRule('retention-period', { ...answers, [groupFact]: false }, claim)).toMatchObject({
      status: 'review_required',
      exception: { standing: 'not_supported' },
    })
    expect(testRule('retention-period', { ...answers, [groupFact]: true }, claim)).toMatchObject({
      status: 'review_required',
      exception: { standing: 'decided' },
    })
  })

  it('tests a §4.51 exemption for the specific rule and keeps a later decision pending', () => {
    const claim = { exception: 'fop-exemption', decision }
    expect(openFacts(testRule('wt-harvest', { ...reserve, 'stand-fop-retention': true }, claim))).toEqual([
      'stand-fop-harvest',
    ])
    expect(testRule('wt-harvest', { ...reserve, 'stand-fop-harvest': false }, claim)).toMatchObject({
      status: 'review_required',
      exception: { standing: 'not_supported' },
    })
    const answers = { ...reserve, 'stand-fop-harvest': true }
    expect(testRule('wt-harvest', answers, claim, '2026-11-16')).toMatchObject({
      status: 'review_required',
      exception: { standing: 'pending' },
    })
    expect(testRule('wt-harvest', answers, claim)).toMatchObject({ exception: { standing: 'decided' } })
  })

  it('keeps equivalent reserve evidence and the minister’s decision separate under §91(2)', () => {
    const pending = { exception: 'equivalent-wtra' }
    expect(openFacts(testRule('wt-harvest', reserve, pending))).toEqual(['wtra-equivalent'])
    expect(testRule('wt-harvest', { ...reserve, 'wtra-equivalent': true }, pending)).toMatchObject({
      status: 'review_required',
      exception: { standing: 'pending' },
    })
    const claim = { ...pending, decision }
    expect(testRule('wt-harvest', { ...reserve, 'wtra-equivalent': false }, claim)).toMatchObject({
      status: 'review_required',
      exception: { standing: 'not_supported' },
    })
    expect(testRule('wt-harvest', { ...reserve, 'wtra-equivalent': true }, claim)).toMatchObject({
      status: 'review_required',
      exception: { standing: 'decided' },
    })
    for (const id of ['retention-block', 'retention-period']) {
      expect(pack.rules.find((rule) => rule.id === id)?.exceptions?.map((item) => item.id)).not.toContain(
        'equivalent-wtra',
      )
    }
  })

  it('keeps older measurements and FSP claims on the release that asked for them', () => {
    let review: ReviewCase = { selected: ['bc.fppr@1.3.0'], date: reviewDate, sets: {} }
    review = setFact(review, old, 'completed', true)
    review = setFact(review, old, 'retention-block', 3)
    review = setClaim(review, old, 'retention-block', { rule: 'retention-block', exception: 'fsp-result', decision })
    const moved = moveToRelease(review, pack, [old, pack])
    expect(moved.selected).toEqual(['bc.fppr@1.4.0'])
    expect(moved.sets['bc.fppr@1.4.0'].facts.map((fact) => fact.id)).toEqual(['completed'])
    expect(moved.sets['bc.fppr@1.4.0'].claims).toBeUndefined()
    expect(moved.sets['bc.fppr@1.3.0']).toEqual(review.sets['bc.fppr@1.3.0'])
  })
})
