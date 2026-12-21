import { decodeFindingsReport, encodeFindingsReport } from '@ahzs645/legalkit/rules'
import { describe, expect, it } from 'vitest'
import { loadThresholdInputs } from '../../../scripts/legal-rules/threshold-texts'
import { thresholdFindingsReport } from './thresholdFindings'
import {
  classTableProblems,
  combine,
  compareReadings,
  findingKey,
  judge,
  parseKey,
  printedComparisons,
  printedPlacement,
  thresholdKey,
  thresholdTreatment,
  thresholdUses,
  type ThresholdUse,
  unitProblems,
} from './thresholds'

const placed = (text: string, value: number, unit?: string) => printedPlacement(printedComparisons(text, value, unit))

describe('printedComparisons', () => {
  it('reads comparator words before and after the number', () => {
    expect(placed('where the OGMA is less than 50 hectares in size', 50, 'ha')).toBe('above')
    expect(placed('an OGMA of 50 hectares or greater', 50, 'ha')).toBe('above')
    expect(placed('where the OGMA is more than 50 hectares in size', 50, 'ha')).toBe('below')
    expect(placed('a cutblock of 1 ha or less', 1, 'ha')).toBe('below')
  })

  it('finds the gap words leave between two strict comparisons', () => {
    const text =
      'where the OGMA is less than 50 hectares in size, notice; where the OGMA is more than 50 hectares in size, notice'
    expect(placed(text, 50, 'ha')).toBe('gap')
  })

  it('requires a known unit, so 5% is not read for 5 hectares', () => {
    expect(placed('no more than 5% of the area', 5, 'ha')).toBeNull()
    expect(placed('no more than 5% of the area', 5, '%')).toBe('below')
  })

  it('reads numbers the law spells out', () => {
    expect(placed('must keep a record of the map for at least five years after', 5, 'years')).toBe('above')
  })

  it('reads comparator symbols in table cells whose unit is in the heading', () => {
    expect(placed('Basal Area to be Retained (%) | S4 stream ; ≥ 10 | S5 stream', 10, '%')).toBe('above')
    expect(placed('Basal Area to be Retained (%) | S4 stream ; >10 | S5 stream', 10, '%')).toBe('below')
  })

  it("reads list items with their chapeau's comparator", () => {
    const text =
      'must not cause the amount of soil disturbance to exceed the following limits: if the standards unit is predominantly comprised of sensitive soils, 5% of the area'
    expect(placed(text, 5, '%')).toBe('below')
  })

  it('distinguishes the Mackenzie gross disturbance ceilings from the 50 ha tier', () => {
    const text =
      'disturbance to the gross area of the OGMA area does not exceed: a. 10% in OGMAs less than 50 hectares; or, b. 5% or 40 hectares, whichever is less, in OGMAs of 50 hectares or greater.'
    expect(placed(text, 10, '%')).toBe('below')
    expect(placed(text, 5, '%')).toBe('below')
    expect(placed(text, 40, 'ha')).toBe('below')
    expect(placed(text, 50, 'ha')).toBe('above')
    expect(placed(text, 40, '%')).toBeNull()
    expect(placed(text.replace('does not exceed', 'is'), 10, '%')).toBeNull()
    expect(placed(text.replace('whichever is less', 'whichever is greater'), 40, 'ha')).toBeNull()
  })

  it('does not read a number with no comparator', () => {
    expect(placed('publicly available for review and comment for a period of 60 days', 60, 'days')).toBeNull()
  })
})

describe('combine and judge', () => {
  it('combines sides and inclusivity', () => {
    expect(combine([])).toBeNull()
    expect(combine([{ placement: 'above', inclusive: true }])).toBe('above')
    expect(
      combine([
        { placement: 'below', inclusive: false },
        { placement: 'above', inclusive: false },
      ]),
    ).toBe('gap')
    expect(
      combine([
        { placement: 'below', inclusive: true },
        { placement: 'above', inclusive: true },
      ]),
    ).toBe('overlap')
    expect(
      combine([
        { placement: 'below', inclusive: true },
        { placement: 'above', inclusive: false },
      ]),
    ).toBe('mixed')
  })

  const use: ThresholdUse = {
    pack: 'p',
    version: '1.0.0',
    rule: 'r',
    where: 'when',
    fact: 'area',
    value: 50,
    unit: 'ha',
    comparisons: ['gt', 'lt'],
    tiered: true,
    placement: 'gap',
  }

  it('flags a rule that copies a gap in the words', () => {
    const v = judge(use, ['less than 50 hectares in size; more than 50 hectares in size'])
    expect(v.agrees).toBe(false)
    expect(v.printed).toBe('gap')
    expect(v.reason).toMatch(/cannot trigger/)
  })

  it('agrees when rule and words put the value on the same side', () => {
    const v = judge({ ...use, comparisons: ['lt'], tiered: false, placement: 'above' }, ['less than 50 hectares'])
    expect(v.agrees).toBe(true)
  })
})

describe('classTableProblems', () => {
  it('finds gaps and overlaps between size classes', () => {
    expect(
      classTableProblems([
        { key: 'under50', maxExclusive: 50 },
        { key: '51to100', minInclusive: 51, maxInclusive: 100 },
        { key: '100up', minInclusive: 100 },
      ]).map((p) => [p.kind, p.from, p.to]),
    ).toEqual([
      ['gap', 50, 51],
      ['overlap', 100, 100],
    ])
    expect(
      classTableProblems([
        { key: 'a', maxExclusive: 50 },
        { key: 'b', minInclusive: 50 },
      ]),
    ).toEqual([])
  })
})

describe('keys', () => {
  it('parses what thresholdKey writes, exceptions included', () => {
    const u = { pack: 'bc.fppr-reporting', rule: 'holder', where: 'exception:small-cutblock', fact: 'ha', value: 1.5 }
    expect(parseKey(thresholdKey(u))).toEqual(u)
    expect(findingKey({ ...u, placement: 'above', printed: 'gap' })).toBe(`${thresholdKey(u)} rule:above words:gap`)
  })
})

describe('thresholds in the shipped packs', () => {
  const { packs, textFor, classTables, readings } = loadThresholdInputs()
  const verdicts = packs.flatMap((p) => thresholdUses(p)).map((u) => judge(u, textFor(u)))

  it('finds thresholds to check', () => {
    expect(verdicts.length).toBeGreaterThan(100)
    expect(verdicts.some((v) => v.agrees)).toBe(true)
  })

  it('has a reading for every threshold the words do not settle, and for every class-table gap or overlap', () => {
    // Run `npx tsx scripts/legal-rules/check-thresholds.mts --seed` to record new findings as `open`.
    expect(compareReadings(verdicts, classTables, readings)).toEqual([])
  })

  it('compares every number fact in one unit', () => {
    expect(packs.flatMap(unitProblems)).toEqual([])
    const [p] = packs.filter((x) => x.parameters.some((q) => q.unit === 'ha'))
    const ha = p.parameters.find((q) => q.unit === 'ha')!
    const fact = p.facts.find((f) => f.type === 'number' && f.unit === 'ha')!
    const broken = {
      ...p,
      parameters: p.parameters.map((q) => (q.id === ha.id ? { ...q, unit: '%' } : q)),
      rules: [{ ...p.rules[0], when: [[{ fact: fact.id, op: 'gt' as const, value: { parameter: ha.id } }]] }],
    }
    expect(unitProblems(broken)).toEqual([
      `${p.id}@${p.version} ${p.rules[0].id} when: ${fact.id} is in ha, parameter ${ha.id} in %.`,
    ])
  })
})

describe('thresholdFindingsReport', () => {
  const { packs, textFor, readings } = loadThresholdInputs()
  const verdicts = packs.flatMap((p) => thresholdUses(p)).map((u) => judge(u, textFor(u)))
  const report = thresholdFindingsReport(verdicts, packs, readings, readings.classTables)

  it('never applies a proposal as a decision or assigns an omitted tier', () => {
    for (const r of [...readings.thresholds, ...readings.classTables]) {
      if (r.status !== 'open') continue
      const t = thresholdTreatment(r)
      if (!('words' in r) || r.words === 'gap') expect(t.level).toBe('unresolved')
      else if ('proposal' in r && r.proposal) expect(t.level).toBe('provisional')
      expect(t.detail.trim()).not.toBe('')
    }
    for (const value of [10, 20]) {
      const row = readings.thresholds.find((r) => r.key === 'bc.fppr:basal-retention:when:basal-pct@' + value)!
      expect(thresholdTreatment({ ...row, status: 'open' }).detail).toContain('equality at ' + value + '%')
      expect(thresholdTreatment({ ...row, status: 'open', proposal: undefined }).level).toBe('unresolved')
    }
  })
  it('is a findings report LegalKit reads back', () => {
    expect(decodeFindingsReport(encodeFindingsReport(report)).entries.length).toBe(report.entries.length)
  })

  it('shows the Robson Valley rule at exactly 50 ha meeting neither tier', () => {
    const entry = report.entries.find((e) =>
      e.id.startsWith('bc.omineca.old-growth:rv-kinbasket-removal:when:ogma-area@50'),
    )
    expect(entry?.finding.status).toBe('review_required')
    expect(entry?.finding.trace[0].groups.flat().map((c) => [c.operator, c.result])).toEqual(
      expect.arrayContaining([
        ['gt', false],
        ['lt', false],
      ]),
    )
  })
})

describe('source-specific boundary checks', () => {
  const { packs, textFor, classTables, readings } = loadThresholdInputs()
  const current = packs.find((p) => p.id === 'bc.fppr' && p.version === '1.5.0')!
  it('requires the right row and column under a minimum heading', () => {
    const u = thresholdUses(current).find((u) => u.rule === 'width-47-area' && u.value === 100)!
    const texts = textFor(u)
    expect(judge(u, texts).agrees).toBe(true)
    expect(
      judge(
        u,
        texts.map((t) => t.replace('S1-A ; 100 ; 0 ; 100', 'S1-A ; 90 ; 0 ; 100')),
      ).agrees,
    ).toBe(false)
    expect(judge({ ...u, riparianClasses: ['S2'] }, texts).agrees).toBe(false)
    expect(
      judge(
        u,
        texts.map((t) => t.replace('the minimum', 'the maximum')),
      ).agrees,
    ).toBe(false)
  })
  it('follows adjacency to the edition’s area limits, while keeping the 40 percent comparison separate', () => {
    const uses = packs
      .filter((p) => p.id === 'bc.fppr')
      .flatMap(thresholdUses)
      .filter((u) => u.rule === 'adjacency' && u.fact === 'combined-area')
    expect(uses.length).toBeGreaterThan(10)
    for (const u of uses) expect(judge(u, textFor(u)).agrees).toBe(true)
    expect(placed('minimum equivalent diameter of 600 mm', 600, 'm')).toBeNull()
    expect(placed('a minimum equivalent diameter of 600 mm', 600, 'mm')).toBe('above')
  })
  it('does not treat an empty sign-off or duplicate as a reviewed threshold', () => {
    const verdicts = packs.flatMap(thresholdUses).map((u) => judge(u, textFor(u)))
    const copy = structuredClone(readings)
    copy.thresholds.push({ ...copy.thresholds[0], status: 'read', readBy: ' ', readOn: '2026-02-30', reading: ' ' })
    expect(compareReadings(verdicts, classTables, copy)).toHaveLength(2)
  })
})
