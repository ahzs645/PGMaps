import { createHash } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import { prepareDeterminations, compareViews, compareDeterminations } from '../../../scripts/legal-rules/benchmark'
import { readPacks } from '../../../scripts/legal-rules/read-packs'
const library = readPacks()

describe('private benchmarks return only totals', () => {
  const key = 'bc.fppr@1.5.0'
  const date = '2026-11-17'
  const facts = { applicable: true, minor: false, holder: true, nar: 90, region: 'Omineca' }
  const block = {
    date,
    selected: [key],
    sets: {
      [key]: {
        format: 'pgmaps-legal-facts/v1',
        pack: 'bc.fppr',
        version: '1.5.0',
        source: 'Invented text for privacy test',
        facts: Object.entries(facts).map(([id, value]) => ({ id, value })),
        claims: [{ rule: 'limit-60', exception: 'salvage' }],
      },
    },
  }
  const bytes = Buffer.from(
    JSON.stringify({
      format: 'pgmaps-dated-backtest/v1',
      cases: [{ caseNumber: 1, dates: { permit: date, harvest: '1999-01-01' }, passes: { record: { block } } }],
    }),
  )
  const target = {
    caseNumber: 1,
    dateKind: 'permit',
    date,
    pass: 'record',
    ordinal: 0,
    instrument: 'bc.fppr',
    rule: 'limit-60',
    outcome: 'review_required',
    exception: { id: 'salvage', standing: 'unanswered' },
    rationale: 'Invented rationale',
    evidenceReference: 'Invented source',
  }
  const panel = {
    format: 'pgmaps-independent-review/v1',
    casesSha256: createHash('sha256').update(bytes).digest('hex'),
    reviewedBy: 'Invented reviewer',
    professionalRole: 'Invented role',
    reviewedOn: date,
    independentOfImplementation: true,
    labels: [target],
  }
  it('prepares blank dated targets without claims or model answers', () => {
    const packet = prepareDeterminations(bytes)
    expect(packet.labels.map((v) => v.dateKind)).toEqual(['permit', 'harvest'])
    expect(packet.labels[0]).toMatchObject({ outcome: '', rule: '', instrument: '', ordinal: 0 })
    expect(JSON.stringify(packet)).not.toMatch(/salvage|Invented|limit-60|Omineca/)
    expect(() => compareDeterminations(bytes, packet, library)).toThrow()
    expect(() => compareDeterminations(bytes, { ...panel, cohort: 'held-out' }, library)).toThrow()
    expect(
      compareDeterminations(bytes, { ...panel, cohort: 'held-out', recordedBeforeComparison: true }, library).cohort,
    ).toBe('held-out')
    expect(
      compareDeterminations(
        bytes,
        { ...panel, labels: [{ ...target, exception: undefined, outcome: 'condition_not_triggered' }] },
        library,
      ).additionalReviews,
    ).toBe(1)
  })
  it('keeps a claimed exception, an unsupported date, an absent rule and missing evidence distinct', () => {
    const result = compareDeterminations(
      bytes,
      {
        ...panel,
        labels: [
          target,
          { ...target, dateKind: 'harvest', date: '1999-01-01' },
          { ...target, rule: 'unrepresented' },
          { ...target, rule: 'adjacency', exception: undefined },
          { ...target, rule: 'retention-period', exception: undefined, outcome: 'indeterminate' },
        ],
      },
      library,
    )
    expect(result).toMatchObject({
      targets: 5,
      matched: 1,
      disagreed: 0,
      outsideDates: 1,
      unrepresented: 1,
      missingEvidence: 1,
      indeterminate: 1,
      unlabelledRows: 0,
    })
    expect(JSON.stringify(result)).not.toContain('Invented')
    expect(
      compareDeterminations(bytes, { ...panel, labels: [{ ...target, exception: undefined }] }, library),
    ).toMatchObject({ disagreed: 1, unlabelledRows: 1 })
  })
  it('refuses stale labels, repeated labels, missing independence or a partial original panel', () => {
    expect(() => compareDeterminations(Buffer.concat([bytes, Buffer.from(' ')]), panel, library)).toThrow()
    expect(() => compareDeterminations(bytes, { ...panel, labels: [target, target] }, library)).toThrow()
    expect(() => compareDeterminations(bytes, { ...panel, independentOfImplementation: false }, library)).toThrow()
    expect(() => compareDeterminations(bytes, { ...panel, labels: [{ ...target, ordinal: 1 }] }, library)).toThrow()
    expect(() => compareDeterminations(bytes, panel, library, true)).toThrow()
  })
  it('keeps reported ratings separate from the numeric guide, including uncertain dates and denominators', () => {
    const r = { percent: 7, numerator: 7, denominator: 100, existingIncluded: true, rating: 'Met' }
    const c = { viaDate: '2024-01', objective: 'PR', reference: [r] }
    const result = compareViews(
      [
        {
          ...c,
          reference: [
            r,
            { ...r, percent: 8 },
            { ...r, denominator: 0 },
            { ...r, existingIncluded: false },
            { ...r, percent: 8, numerator: 8, rating: 'Not met' },
            { ...r, rating: null },
          ],
        },
        { ...c, viaDate: '2026-11' },
        { ...c, viaDate: null },
      ],
      library,
    )
    expect(result).toMatchObject({
      records: 8,
      screened: 4,
      metWithin: 1,
      metAbove: 1,
      notMetAbove: 1,
      ungraded: 1,
      missingMeasurement: 1,
      unclearScope: 1,
      outsideDates: 1,
      missingDate: 1,
      ratioDifferences: 1,
      ratioChangesTrigger: 1,
    })
  })
})
