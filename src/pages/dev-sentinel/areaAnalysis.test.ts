import { describe, it, expect } from 'vitest'
import { completeSummer, historyRows, summerPlan } from './areaAnalysis'
import type { AreaHistory } from './areaHistory'

describe('Summers against recorded activity', () => {
  it('excludes the start, finish and any incomplete summer', () => {
    expect(completeSummer(new Date('2026-08-31T23:59Z'))).toBe(2025)
    expect(completeSummer(new Date('2026-09-01T00:00Z'))).toBe(2026)
    expect(summerPlan(2021, 2023, 2026)).toEqual([2020, 2024, 2026])
    expect(summerPlan(2018, 2018, 2025)).toEqual([2017, 2019, 2025])
  })
  it('does not invent historic or immature baselines', () => {
    expect(summerPlan(2002, 2003, 2025)).toEqual([2025])
    expect(summerPlan(null, null, 2025)).toEqual([2025])
    expect(summerPlan(2024, 2024, 2025)).toEqual([2025])
    expect(summerPlan(2025, 2025, 2025)).toEqual([2025])
  })
  it('keeps distinct overlapping disturbances and sorts by completion when known', () => {
    const rows = historyRows({
      fire: { events: [{ year: 2023 }] },
      harvest: { events: [{ year: 2022, endYear: 2024 }, { year: null }] },
    } as AreaHistory)
    expect(rows.map((e) => [e.kind, e.year])).toEqual([
      ['harvest', 2022],
      ['fire', 2023],
      ['harvest', null],
    ])
  })
})
