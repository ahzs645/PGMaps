import { describe, expect, it } from 'vitest'
import type { FactSet } from '../../../../packages/legal-rules/src/contract'
import { samplePlan } from '../plan'
import { analyzePlan } from '../planAnalysis'
import { BASELINE_SOURCE_LABELS } from '../baselineImport'
import type { Plan } from '../plan'
import { alternativesCompared, defaultTrendYear, measuredTrend, pathways, trendMeasurements } from './pathways'

const facts = (entries: FactSet['facts']): FactSet => ({
  format: 'pgmaps-legal-facts/v1',
  pack: 'bc.pgtsa.biodiversity',
  version: '1.2.0',
  source: 'test',
  facts: entries,
})

describe('D.5 pathways', () => {
  const some = samplePlan()
  /** The same plan with its whole unit's cutblocks read, which the targets are for. */
  const plan: Plan = {
    ...some,
    area: {
      ...some.area,
      unit: { source: 'Unit A', geometry: some.blocks[0].shapes[0].geometry },
      baselineRead: { fromYear: some.area.startYear - 20, marginMetres: 5000, readOn: '2026-12-23' },
    },
    baseline: some.baseline.map((d) => ({ ...d, source: `${BASELINE_SOURCE_LABELS.cutblocks}, record 1` })),
  }
  const result = analyzePlan(some, { schedule: 'proposed', year: 2026 })

  it('measures no trend toward unit targets from a few openings', () => {
    const trend = measuredTrend(some, result)
    expect(trend).toBeNull()
    expect(trendMeasurements(some, trend, 'Proposed')).toEqual([])
    const [b] = pathways(some, facts([{ id: 'applicable', value: true }]), result)
    expect(b.steps.find((s) => s.id === 'trend')).toMatchObject({
      state: 'open',
      detail: expect.stringContaining('only some of its openings are loaded'),
    })
  })

  it('measures the trend over the period after the proposal first cuts', () => {
    expect(defaultTrendYear(plan)).toBe(2031)
    const run = result.runs.find((r) => r.schedule === 'proposed')!
    expect(measuredTrend(plan, result)).toMatchObject({
      year: 2031,
      movedAway: run.movedAway[1],
      growth: run.distanceGrowth[1],
    })
    expect(typeof run.movedAway[1]).toBe('boolean')
    expect(typeof run.distanceGrowth[1]).toBe('number')
  })

  it('counts the sample’s schedules as a comparison with no further harvest', () => {
    expect(alternativesCompared(plan)).toEqual({ cutsNothing: true, others: 1, total: 3 })
  })

  it('needs a person’s determination before a rationale step is done, and names no approval for D.5(b)', () => {
    const [b, a] = pathways(plan, facts([{ id: 'applicable', value: true }]), result)
    expect(b.steps.find((s) => s.id === 'trend')!.state).toBe('done')
    expect(b.steps.find((s) => s.id === 'determination')!.state).toBe('open')
    expect(b.steps.some((s) => /approv/i.test(s.label))).toBe(false)
    expect(a.steps.some((s) => s.id === 'approved')).toBe(true)
  })

  it('says a pathway is not needed or does not apply rather than passed', () => {
    expect(pathways(plan, facts([{ id: 'applicable', value: false }]), result)[0].status).toBe('Does not apply')
    const answered = facts([
      { id: 'applicable', value: true },
      { id: 'patch-unachievable', value: false },
    ])
    expect(pathways(plan, answered, result)[0].status).toBe('Not needed')
  })
})
