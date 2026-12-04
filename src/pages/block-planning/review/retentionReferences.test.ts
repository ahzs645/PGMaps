import { describe, expect, it } from 'vitest'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { parsePack, releaseKey, type Scalar } from '../../../../packages/legal-rules/src/contract'
import { instrumentOf } from '@/lib/legal/review/caseEdits'
import { openFacts } from '@/lib/legal/review/questions'
import { newReviewCase } from '@/lib/legal/review/scopes'

const library = Object.values(
  import.meta.glob('../../../../packages/legal-rules/packs/*.json', { eager: true, import: 'default' }),
).map(parsePack)

const agreement = { applicable: true, holder: true, fibre: false, completed: true }
const forestPlan = {
  tenure: 'A forest licence, tree farm licence, community forest agreement, timber licence or major licence to cut',
  fdu: true,
  'fsp-standing': 'It is in its term',
}
const meetsPlan = 'Yes, and the design achieves it or carries it out'
const shortOfPlan = 'Yes, and the design falls short of it'

function replay(date: string, instrument: string, answers: Record<string, Scalar>) {
  const key = newReviewCase('block', date, library).selected.find((key) => instrumentOf(key) === instrument)
  const pack = library.find((pack) => releaseKey(pack) === key)!
  const result = assess(
    date,
    [pack],
    [
      {
        format: 'pgmaps-legal-facts/v1',
        pack: pack.id,
        version: pack.version,
        source: 'Independent public reference test',
        facts: Object.entries(answers).map(([id, value]) => ({ id, value })),
      },
    ],
  ).releases[0]
  return { key, finding: (rule: string) => result.findings.find((finding) => finding.rule === rule)! }
}

describe('wildlife tree retention references on the recorded dates', () => {
  // Forest Practices Board IRC252, PDF pp. 16–17, and RESULTS opening 1709721.
  // https://www.bcfpb.ca/wp-content/uploads/2024/10/IRC252-Mgmt-Old-Forests-on-Quadra-Island.pdf#page=16
  it('raises the Quadra shared-reserve issue under the applicable FSP', () => {
    const date = '2018-06-22'
    const plan = replay(date, 'bc.forest-permits', { ...forestPlan, 'fsp-stand': shortOfPlan })
    expect(plan.finding('fsp-results')).toMatchObject({ provision: '21(1)–(3)', status: 'review_required' })

    const practices = replay(date, 'bc.fppr', agreement)
    expect(practices.key).toBe('bc.fppr@1.3.20180101')
    // The Board attributed the 4.4 ha reserve to the parent opening and rejected its use for 12-301.
    // Keep the default percentage unanswered while the credited area for this block is unverified.
    expect(openFacts(practices.finding('retention-block'))).toEqual(['retention-block'])
  })

  it.each([
    ['12-110', '2017-10-10'], // Opening 1704241, 1.0 ha reported as RMA.
    ['12-108A', '2021-05-03'], // Opening 1762131, 0.9 ha reported as RMA.
    ['12-650', '2017-07-14'], // Opening 1690232, reported as WTR.
    ['12-108', '2022-12-06'], // Opening 1777189, reported as WTR.
    ['NOR517', '2019-06-20'], // Opening 1722126, IRC236 Table 3.
    ['NOR519', '2019-07-17'], // Opening 1722421, IRC236 Table 3.
    ['NOR518', '2020-04-07'], // Opening 1735074, IRC236 Table 3.
  ])('records the FSP stand result for %s while keeping other results open', (_block, date) => {
    // IRC252, PDF pp. 16–17, confirms co-located WTR and riparian reserves. IRC236, PDF p. 12,
    // confirms the stand result for each named block. Neither source answers every FSP topic.
    // https://www.bcfpb.ca/wp-content/uploads/2021/05/IRC236-PG-Fisher-Habitat.pdf#page=12
    const evidenceNeeded = replay(date, 'bc.forest-permits', forestPlan).finding('fsp-results')
    expect(openFacts(evidenceNeeded)).toContain('fsp-stand')
    const assessment = replay(date, 'bc.forest-permits', { ...forestPlan, 'fsp-stand': meetsPlan }).finding(
      'fsp-results',
    )
    expect(assessment.status).toBe('missing_evidence')
    expect(openFacts(assessment)).not.toContain('fsp-stand')
    expect(openFacts(assessment)).toContain('fsp-soils')
  })

  it('asks for the BCTS plan result even when both default FPPR percentages are untriggered', () => {
    // Signed FSP 914, p. 53. One cutblock over 40 ha NAR requires 5% on that block and 10%
    // across the timber sale. These example values are hypothetical and test both scopes.
    // https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/bc-timber-sales/environmental-stewardship-sustainability/forest-stewardship-plans/kootenay/kootenay-fsp-914-approved/kootenay_fsp914_approved_signed.pdf#page=53
    const date = '2025-09-03'
    const practices = replay(date, 'bc.fppr', {
      ...agreement,
      'retention-block': 4.5,
      'period-ended': true,
      'retention-period': 8,
    })
    expect(practices.key).toBe('bc.fppr@1.4.20240715')
    expect(practices.finding('retention-block').status).toBe('condition_not_triggered')
    expect(practices.finding('retention-period').status).toBe('condition_not_triggered')

    const timberSalePlan = {
      ...forestPlan,
      tenure: 'BC Timber Sales, under a timber sale licence',
      'landscape-area': 'No',
    }
    const planEvidence = replay(date, 'bc.forest-permits', timberSalePlan)
    expect(openFacts(planEvidence.finding('fsp-results'))).toContain('fsp-stand')
    const assessment = replay(date, 'bc.forest-permits', { ...timberSalePlan, 'fsp-stand': shortOfPlan })
    expect(assessment.finding('fsp-results').status).toBe('review_required')
  })

  it.each(['2019-07-15', '2019-08-19'])('keeps the two W2031 questions independent on %s', (date) => {
    // IRC244, PDF p. 4, documents 27.1 ha of mapped reserves in the 715 ha woodlot. IRC252,
    // PDF p. 26, documents the strategy shortfall on 19-01 and 19-02 and the missing tree assessments.
    // https://www.bcfpb.ca/wp-content/uploads/2022/06/IRC244-Quadra-Island-Woodlot.pdf#page=4
    const holder = { land: 'Crown land', 'licence-area': 'A woodlot licence', 'woodlot-holder': true }
    const record = replay(date, 'bc.woodlot-practices', { ...holder, 'wtra-share': (100 * 27.1) / 715 })
    expect(new Set(openFacts(record.finding('wildlife-tree-area')))).toEqual(new Set(['wtra-lower']))
    expect(openFacts(record.finding('wildlife-trees'))).toEqual(['wildlife-trees'])

    const confirmedTreeRemoval = replay(date, 'bc.woodlot-practices', { ...holder, 'wildlife-trees': true })
    expect(confirmedTreeRemoval.finding('wildlife-trees').status).toBe('review_required')
    expect(confirmedTreeRemoval.finding('wildlife-tree-area').status).toBe('missing_evidence')
  })
})
