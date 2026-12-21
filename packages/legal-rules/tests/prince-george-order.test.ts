import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import benchmark from '../observations/fpb-irc-235.json'
import regional from '../packs/bc-pgtsa-biodiversity.json'
import { parsePack } from '../src/contract'
import { assess } from '../engine/evaluate'
import { patchDistributionDistance, screenOldForestTarget } from '../src/screen.mjs'
import { analyze } from '../../../src/pages/forest-patches/analysis'
import { distributionDistance, patchFacts, trendsAway } from '../../../src/pages/forest-patches/legalEvidence'
import { bins, exampleProject, movementTowardTarget, order, table } from '../../../src/pages/forest-patches/project'

const pack = parsePack(regional)
function review(facts: Record<string, boolean | null>, date = '2019-12-31') {
  return assess(
    date,
    [pack],
    [
      {
        format: 'pgmaps-legal-facts/v1',
        pack: pack.id,
        version: pack.version,
        source: 'Test of the historical instrument',
        facts: Object.entries(facts).map(([id, value]) => ({ id, value })),
      },
    ],
  )
}

describe('Prince George TSA, Board Appendix 1, 2019', () => {
  it('reproduces both numeric screens on all 49 published unit rows across three districts', () => {
    const deficits: Record<string, number> = {}
    const board = benchmark.oldForest2019.units
    const units = order.oldAndInteriorForest
    expect(board).toHaveLength(49)
    expect(new Set(board.map((r) => r.unit)).size).toBe(49)
    expect(units).toHaveLength(board.length)
    for (const row of board) {
      const unit = units.find((u) => u.unit === row.unit && u.district === row.district)!
      expect([unit.oldForestMinPct, unit.interiorOfRequiredOldForestMinPct], unit.unit).toEqual([
        row.oldPercent,
        row.interiorPercent,
      ])
      const screen = screenOldForestTarget(unit, {
        cflbAreaHa: row.cflbHa,
        qualifyingOldForestHa: row.oldHa,
        qualifyingOldInteriorForestHa: row.interiorHa,
      })
      expect(screen.bindingDecision).toBe(false)
      // The report prints the inputs and minima to whole hectares.
      expect(Math.abs(screen.requiredOldHa - row.requiredOldHa), unit.unit).toBeLessThan(1)
      expect(Math.abs(screen.requiredInteriorHa - row.requiredInteriorHa), unit.unit).toBeLessThan(1)
      expect(screen.oldForestDeficitHa > 0, unit.unit).toBe(row.oldHa < row.requiredOldHa)
      expect(screen.interiorForestDeficitHa > 0, unit.unit).toBe(row.interiorHa < row.requiredInteriorHa)
      expect(screen.interiorForestDeficitHa, unit.unit).toBe(0)
      if (screen.status === 'below_numeric_targets') deficits[row.unit] = Math.round(screen.oldForestDeficitHa)
      else expect(screen.status).toBe('meets_numeric_targets_only')
    }
    expect(deficits).toEqual({ A4: 4465, A24: 887 })
  })
  it('flips the historical A15 numeric screen if 11 qualifying hectares are reclassified', () => {
    const u = order.oldAndInteriorForest.find((u) => u.unit === 'A15' && u.district === 'Prince George')!
    const row = benchmark.oldForest2019.units.find((u) => u.unit === 'A15' && u.district === 'Prince George')!
    const screen = (reclassifiedHa: number) =>
      screenOldForestTarget(u, {
        cflbAreaHa: row.cflbHa,
        qualifyingOldForestHa: row.oldHa - reclassifiedHa,
        qualifyingOldInteriorForestHa: row.interiorHa,
      }).status
    expect(screen(10)).toBe('meets_numeric_targets_only')
    expect(screen(11)).toBe('below_numeric_targets')
  })
  it('can flag an interior deficit independently of the old-forest minimum', () => {
    const unit = order.oldAndInteriorForest.find((u) => u.unit === 'A4')!
    const areas = { cflbAreaHa: 1000, qualifyingOldForestHa: 290, qualifyingOldInteriorForestHa: 25 }
    expect(screenOldForestTarget(unit, areas)).toMatchObject({
      requiredOldHa: 260,
      requiredInteriorHa: 26,
      oldForestDeficitHa: 0,
      interiorForestDeficitHa: 1,
    })
    expect(screenOldForestTarget(unit, { ...areas, qualifyingOldInteriorForestHa: 26 }).status).toBe(
      'meets_numeric_targets_only',
    )
    for (const invalid of [{ qualifyingOldForestHa: 1001 }, { qualifyingOldInteriorForestHa: 291 }, { cflbAreaHa: 0 }])
      expect(screenOldForestTarget(unit, { ...areas, ...invalid }).status).toBe('indeterminate')
    for (const pct of [null, NaN, -1, 101])
      expect(screenOldForestTarget({ ...unit, oldForestMinPct: pct }, areas).status).toBe('indeterminate')
  })
})

describe('TSA patch targets and district-specific observations, Board Appendix 4', () => {
  it('compares the two trigger definitions on published shares and withholds incomplete pairs', () => {
    // A sensitivity check only. The 2018 method and inventory changed. No projection, actual
    // applicability or D.5 determination is inferred from these two reported distributions.
    const load = (version: string) =>
      parsePack(JSON.parse(readFileSync(`packages/legal-rules/packs/bc-pgtsa-planning-${version}.json`, 'utf8')))
    const prior = load('1.2.0')
    const current = load('1.3.0')
    const status = (p: typeof prior, rule: string, id: string, value: number | boolean | null) => {
      const findings = assess(
        '2018-12-31',
        [p],
        [
          {
            format: 'pgmaps-legal-facts/v1',
            pack: p.id,
            version: p.version,
            source: 'Appendix 4 sensitivity check assuming applicability',
            facts: [
              { id: 'applicable', value: true },
              { id, value },
            ],
          },
        ],
      ).releases[0].findings
      expect(findings.find((f) => f.rule === 'rationale')?.status).toBe('missing_evidence')
      return findings.find((f) => f.rule === rule)?.status
    }
    const withheld: string[] = []
    const changed: string[] = []
    let beforeCount = 0
    let afterCount = 0
    for (const { district, ndu, target, observed2015, observed2018 } of benchmark.youngForest.distributions) {
      const label = district + ' / ' + ndu
      const record = (v: number[]) => Object.fromEntries(bins.map((b, i) => [b, v[i]]))
      const distance = (observed: number[] | null) => {
        if (!observed || !target) return null
        const screen = patchDistributionDistance(record(observed), record(target))
        return screen.status === 'advisory_only' ? screen.distancePercentagePoints : null
      }
      const start = distance(observed2015)
      const end = distance(observed2018)
      const usable = start !== null && end !== null
      const movements = usable
        ? target!.map((t, i) => movementTowardTarget(observed2015![i], observed2018![i], t)!)
        : null
      const old = status(prior, 'trend', 'patch-class-away', trendsAway(movements))
      const now = status(current, 'distribution-trend', 'patch-distance-growth', usable ? end - start : null)
      if (!usable) {
        withheld.push(label)
        expect([old, now], label).toEqual(['missing_evidence', 'missing_evidence'])
        continue
      }
      for (const answer of [old, now]) expect(['review_required', 'condition_not_triggered'], label).toContain(answer)
      if (old === 'review_required') beforeCount++
      if (now === 'review_required') afterCount++
      if (old !== now) changed.push(label)
    }
    expect(withheld).toEqual([
      'Fort St. James / Moist Interior - Plateau', // 2015 shares total 99.1%
      'Fort St. James / Northern Boreal Mountains',
      'Prince George / Boreal Foothills - Mountain',
    ])
    expect([beforeCount, afterCount]).toEqual([9, 7])
    expect(changed).toEqual(['Prince George / McGregor Plateau', 'Prince George / Wet Trench - Mountain'])
  })
  it('checks all nine target groups and preserves the two different kinds of missing data', () => {
    expect(benchmark.youngForest.classOrder).toEqual(bins)
    const records = benchmark.youngForest.distributions
    expect(records).toHaveLength(14)
    expect(new Set(records.filter((r) => r.target).map((r) => r.ndu))).toEqual(new Set(table.targets.map((t) => t.ndu)))
    for (const row of records) {
      const target = table.targets.find((t) => t.ndu === row.ndu)
      expect(target ? bins.map((b) => target.percent[b]) : null, row.ndu).toEqual(row.target)
      if (row.target === null || row.observed2015 === null) {
        expect(row.observed2018).toBeNull()
        expect(row.ndu).toBe(row.target === null ? 'Boreal Foothills - Mountain' : 'Northern Boreal Mountains')
      }
    }
  })
  const closerByUnit: Record<string, boolean[]> = {
    'McGregor Plateau': [false, true, true, true],
    'Moist Interior - Mountain': [false, true, false, false],
    'Moist Interior - Plateau': [false, false, false, false],
    'Wet Mountain': [true, true, true, true],
    'Wet Trench - Mountain': [true, true, true, false],
    'Wet Trench - Valley': [false, true, false, false],
  }
  it.each(benchmark.youngForest.distributions.filter((r) => r.district === 'Prince George' && r.target))(
    'replays the 2015 and 2018 class movements in $ndu without inferring D.5(b)',
    (row) => {
      const target = table.targets.find((t) => t.ndu === row.ndu)!.percent
      const record = (v: number[]) => Object.fromEntries(bins.map((b, i) => [b, v[i]]))
      for (const v of [row.observed2015!, row.observed2018!])
        expect(patchDistributionDistance(record(v), target).status).toBe('advisory_only')
      const changes = bins.map((b, i) => movementTowardTarget(row.observed2015![i], row.observed2018![i], target[b])!)
      expect(changes.map(Math.sign)).toEqual(closerByUnit[row.ndu].map((closer) => (closer ? 1 : -1)))
      const findings = review({ applicable: true, 'patch-class-away': changes.some((v) => v < 0) }).releases[0].findings
      expect(findings.find((f) => f.rule === 'trend')?.status).toBe(
        row.ndu === 'Wet Mountain' ? 'condition_not_triggered' : 'review_required',
      )
      expect(findings.find((f) => f.rule === 'rationale')?.status).toBe('missing_evidence')
    },
  )
  it('measures the distance the 1.3.0 trend rule compares, for every published distribution', () => {
    let compared = 0
    for (const row of benchmark.youngForest.distributions)
      for (const observed of [row.observed2015, row.observed2018]) {
        if (!row.target || !observed) continue
        const record = (v: number[]) => Object.fromEntries(bins.map((b, i) => [b, v[i]]))
        // The screen refuses a printed row whose rounded shares stray from 100 by more than 0.2.
        const advisory = patchDistributionDistance(record(observed), record(row.target))
        if (advisory.status !== 'advisory_only') continue
        const summed = distributionDistance(observed.map((percent, i) => ({ percent, target: row.target![i] })))
        expect(summed).toBeCloseTo(advisory.distancePercentagePoints, 10)
        compared++
      }
    expect(compared).toBeGreaterThan(12)
  })
  it('rejects impossible individual percentages even if their sum is 100', () => {
    const target = table.targets[0].percent
    expect(patchDistributionDistance({ ...target, under50ha: -1, between51and100ha: 16 }, target).status).toBe(
      'indeterminate',
    )
    expect(patchDistributionDistance(target, { ...target, over1000ha: 101 }).status).toBe('indeterminate')
  })
})

describe('Prince George order release, scope and independent alternatives', () => {
  it('exercises all 81 combinations of scope, trend, and both D.5 determinations', () => {
    const states = [true, false, null]
    for (const applicable of states)
      for (const trend of states)
        for (const old of states)
          for (const patch of states) {
            const report = review({
              applicable,
              'patch-class-away': trend,
              'old-unachievable': old,
              'patch-unachievable': patch,
            })
            expect(report.bindingDecision).toBe(false)
            for (const [id, value, actions] of [
              ['trend', trend, ['review']],
              ['recruitment', old, ['submit', 'obtain-approval', 'implement']],
              ['rationale', patch, ['submit']],
            ] as const) {
              const finding = report.releases[0].findings.find((f) => f.rule === id)!
              const status =
                applicable === false
                  ? 'outside_scope'
                  : applicable === null || value === null
                    ? 'missing_evidence'
                    : value
                      ? 'review_required'
                      : 'condition_not_triggered'
              expect(finding.status).toBe(status)
              expect(finding.actions?.map((a) => a.kind)).toEqual(status === 'review_required' ? actions : undefined)
            }
          }
  })
  it.each([
    ['2004-10-19', false],
    ['2004-10-20', true],
    ['2026-11-23', true],
    ['2026-11-24', false],
  ])('respects the source date window on %s', (date, covered) => {
    const findings = review({}, date as string).releases[0].findings
    expect(findings.every((r) => r.status === (covered ? 'missing_evidence' : 'outside_source_window'))).toBe(true)
  })
  it('keeps D.1–D.4 as reviewed evidence, including the conditional D.4 cap', () => {
    expect(order.alternativesAndInterpretations.map((a) => a.id)).toEqual([
      'D.1',
      'D.2',
      'D.3',
      'D.4',
      'D.5(a)',
      'D.5(b)',
    ])
    expect(order.alternativesAndInterpretations.every((a) => a.requiresReview)).toBe(true)
    expect(order.alternativesAndInterpretations.find((a) => a.id === 'D.4')?.maxPercentOfOldForestObjective).toBe(20)
    expect(pack.rules.map((r) => r.id)).toEqual(['trend', 'recruitment', 'rationale'])
  })
  it('preserves unknown measurements and compares matching classes in the planner', () => {
    const project = { ...exampleProject(), district: 'Prince George' }
    const result = analyze(project, 2031, 'proposed')
    const measured = () => patchFacts(project, result, 2031, 'proposed').facts[0].value
    const row = result.timeline.find((r) => r.year === 2031 && r.scenario === 'proposed')!
    const original = measured()
    expect(typeof original).toBe('number')
    row.classes.reverse()
    expect(measured()).toBe(original)
    row.classes[0].percent = null
    expect(measured()).toBeNull()
    expect(patchFacts(project, result, 2026, 'proposed').facts[0].value).toBeNull()
  })
})

// FPB/IRC/235 Table 1 is a separate published aggregate against which to check
// Appendix 1 and the signed order. No unit label or required amount feeds the prediction.
it('matches the Board’s independently published district deficit counts and hectares',()=>{
 const totals: Record<string,{units:number,deficits:number,deficitHa:number}>={}
 for(const row of benchmark.oldForest2019.units){
  const unit = order.oldAndInteriorForest.find(u=>u.unit===row.unit && u.district===row.district)!
  const result=screenOldForestTarget(unit,{cflbAreaHa:row.cflbHa,qualifyingOldForestHa:row.oldHa,qualifyingOldInteriorForestHa:row.interiorHa})
  expect(result.status).not.toBe('indeterminate')
  const t=totals[row.district]??={units:0,deficits:0,deficitHa:0}
  t.units++
  if(result.oldForestDeficitHa>0)t.deficits++
  t.deficitHa+=Math.round(result.oldForestDeficitHa)
 }
 expect(totals).toEqual({
  'Fort St. James':{units:17,deficits:0,deficitHa:0},
  'Vanderhoof':{units:7,deficits:0,deficitHa:0},
  'Prince George':{units:25,deficits:2,deficitHa:5352}
 })
})
