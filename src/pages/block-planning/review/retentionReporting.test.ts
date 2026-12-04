import { describe, expect, it } from 'vitest'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { parsePack, releaseKey, type Claim, type Scalar } from '../../../../packages/legal-rules/src/contract'
import { openFacts } from '@/lib/legal/review/questions'
import { changeReviewDate } from '@/lib/legal/review/releaseHistory'
import { newReviewCase, REVIEW_SCOPES } from '@/lib/legal/review/scopes'

const library = Object.values(
  import.meta.glob('../../../../packages/legal-rules/packs/*.json', { eager: true, import: 'default' }),
).map(parsePack)
const id = 'bc.fppr-reporting'
const holder = { reporter: 'An agreement holder', 'holder-period': true, 'report-due': true }
const manager = { reporter: 'A timber sales manager', 'manager-period': true, 'report-due': true }

function replay(date: string, answers: Record<string, Scalar>, claim?: Claim) {
  const key = newReviewCase('block', date, library).selected.find((entry) => entry.startsWith(`${id}@`))!
  const pack = library.find((pack) => releaseKey(pack) === key)!
  const facts = {
    format: 'pgmaps-legal-facts/v1' as const,
    pack: pack.id,
    version: pack.version,
    source: 'Annual reporting regression',
    facts: Object.entries(answers).map(([id, value]) => ({ id, value })),
    ...(claim && { claims: [claim] }),
  }
  const result = assess(date, [pack], [facts]).releases[0]
  return {
    key,
    pack,
    facts,
    holder: result.findings.find((finding) => finding.rule === 'holder-reserve-report')!,
    manager: result.findings.find((finding) => finding.rule === 'manager-reserve-report')!,
  }
}

describe('annual wildlife tree retention reporting', () => {
  it('raises the reporting issue documented by the Valemount audit using the historical release', () => {
    // ARC269, PDF p. 10. The Board verified missing reserve information on three thinning blocks.
    // https://www.bcfpb.ca/wp-content/uploads/2024/12/ARC269-Valemount.pdf#page=10
    const cutoff = '2023-07-28'
    const record = replay(cutoff, { ...holder, 'holder-reserves-reported': false })
    const practicePack = library.find((p) => releaseKey(p) === 'bc.fppr@1.3.20210311')!
    expect(record.key).toBe(`${id}@1.0.20140422`)
    expect(record.holder.status).toBe('review_required')
    expect(record.manager.status).toBe('outside_scope')
    expect(record.pack.facts.find((f) => f.id === 'holder-reserves-reported')?.label).toContain('district manager')

    // A hypothetical confirmed 8% credit compares separately from the observed reporting issue.
    const practices = assess(
      cutoff,
      [practicePack],
      [
        {
          format: 'pgmaps-legal-facts/v1',
          pack: practicePack.id,
          version: practicePack.version,
          source: 'Hypothetical retained area for the comparison',
          facts: Object.entries({
            applicable: true,
            holder: true,
            fibre: false,
            completed: true,
            'retention-block': 8,
          }).map(([id, value]) => ({ id, value })),
        },
      ],
    ).releases[0]
    expect(practices.findings.find((f) => f.rule === 'retention-block')?.status).toBe('condition_not_triggered')
  })

  it('waits for the appropriate deadline and filed evidence', () => {
    const before = replay('2026-05-31', { ...holder, 'report-due': false, 'holder-reserves-reported': false })
    expect(before.holder.status).toBe('outside_scope')
    expect(replay('2026-06-01', { ...holder, 'holder-period': false }).holder.status).toBe('outside_scope')
    expect(openFacts(replay('2026-06-01', holder).holder)).toEqual(['holder-reserves-reported'])
    expect(replay('2026-06-01', { ...holder, 'holder-reserves-reported': true }).holder.status).toBe(
      'condition_not_triggered',
    )
  })

  it('checks the exact small-cutblock exception and keeps the filing finding traceable', () => {
    const claim = { rule: 'holder-reserve-report', exception: 'small-cutblock' }
    const date = '2026-06-01'
    const answers = { ...holder, 'holder-reserves-reported': false, 'reporting-cutblock-ha': 0.9 }
    expect(openFacts(replay(date, answers, claim).holder)).toEqual(['small-cutblock-adjacency'])
    expect(replay(date, { ...answers, 'small-cutblock-adjacency': false }, claim).holder).toMatchObject({
      status: 'review_required',
      exception: { standing: 'relied_on' },
    })
    expect(replay(date, { ...answers, 'small-cutblock-adjacency': true }, claim).holder).toMatchObject({
      exception: { standing: 'not_supported' },
    })
    expect(replay(date, { ...answers, 'reporting-cutblock-ha': 1 }, claim).holder).toMatchObject({
      exception: { standing: 'not_supported' },
    })
  })

  it('keeps the exempt licence holder and the timber sales manager on separate paths', () => {
    const claim = { rule: 'holder-reserve-report', exception: 'excluded-holder' }
    const date = '2025-06-01'
    expect(
      replay(date, { ...holder, 'holder-reserves-reported': false, 'holder-excluded': true }, claim).holder,
    ).toMatchObject({
      exception: { standing: 'relied_on' },
    })
    const bcts = replay(date, { ...manager, 'holder-excluded': true, 'manager-reserves-reported': false })
    expect(bcts.holder.status).toBe('outside_scope')
    expect(bcts.manager.status).toBe('review_required')
    expect(bcts.pack.rules.find((rule) => rule.id === bcts.manager.rule)?.exceptions?.map((x) => x.id)).toEqual([
      'small-cutblock',
    ])
  })

  it('can review both reporting duties with separate filing evidence', () => {
    const answers = { ...holder, ...manager, reporter: 'Both', 'manager-reserves-reported': true }
    const oneRecord = replay('2025-06-01', answers)
    expect(openFacts(oneRecord.holder)).toEqual(['holder-reserves-reported'])
    expect(oneRecord.manager.status).toBe('condition_not_triggered')
    const bothRecords = replay('2025-06-01', { ...answers, 'holder-reserves-reported': false })
    expect(bothRecords.holder.status).toBe('review_required')
    expect(bothRecords.manager.status).toBe('condition_not_triggered')
  })

  it('carries the reporting period answers across the April 2024 change in recipient', () => {
    const before = replay('2024-03-31', { ...holder, 'holder-reserves-reported': true })
    const review = { date: '2024-03-31', selected: [before.key], sets: { [before.key]: before.facts } }
    const changed = changeReviewDate(review, '2024-04-01', REVIEW_SCOPES.block.releases, library)
    const modern = changed.sets[`${id}@1.0.20240401`]
    expect(modern.facts.map((fact) => fact.id)).toEqual(['reporter', 'holder-period', 'report-due'])
    expect(replay('2024-04-01', holder).pack.facts.find((f) => f.id === 'holder-reserves-reported')?.label).toContain(
      'to the minister',
    )
  })
})
