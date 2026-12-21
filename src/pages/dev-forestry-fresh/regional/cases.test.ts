import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { allocations, schedules, type CrewData, type MillData } from './cases'

const crews: CrewData = JSON.parse(readFileSync(new URL('../data/crews.json', import.meta.url), 'utf8'))
const mills: MillData = JSON.parse(readFileSync(new URL('../data/mills.json', import.meta.url), 'utf8'))

describe('FRESH first-year schedules', () => {
  it('keeps the independent PG run apart from the three Quesnel cases and the timed-out PG run', () => {
    const pg = schedules('pg', crews)
    const q = schedules('q', crews)
    expect(pg.map((c) => c.id)).toEqual(['pg_case'])
    expect(q.map((c) => c.id)).toEqual(['base_case', 'level_75', 'level_50'])
    expect([...pg, ...q].map((c) => c.plan.assignments)).toEqual([42672, 11736, 7948, 5304])
    expect(crews.landingTable).toHaveLength(14)
    expect(crews.landingTable.reduce((sum, r) => sum + Number(r.machine_days), 0)).toBe(pg[0].plan.assignments)
    expect(crews.landingTable.reduce((sum, r) => sum + Number(r.terminal_m3), 0)).toBeCloseTo(
      pg[0].plan.delivered_m3,
      1,
    )
    expect(schedules('pg', { ...crews, days: [] })).toEqual([])
  })

  it('accounts for each role and the inactive tail of each 130-day schedule', () => {
    for (const { days, plan } of [...schedules('pg', crews), ...schedules('q', crews)]) {
      expect(days).toHaveLength(130)
      expect(days.filter((d) => d.assignments > 0)).toHaveLength(plan.active_days)
      expect(days.reduce((sum, d) => sum + d.assignments, 0)).toBe(plan.assignments)
      expect(
        days.every(
          (d, i) =>
            d.day === i + 1 &&
            d.assignments <= plan.machines &&
            d.assignments === d.feller_buncher + d.grapple_skidder + d.processor + d.loader,
        ),
      ).toBe(true)
    }
  })
})

describe('FRESH mill scenarios', () => {
  it.each([
    ['24', 'BC-SAW-389', 16321512.28, 11],
    ['26', 'BC-PAP-964', 459623.01, 9],
  ] as const)('holds the baseline supply of each point fixed across TSA %s', (id, mill, cost, count) => {
    const study = mills.mills[id]
    expect(study.models).toHaveLength(count)
    expect(allocations(study, mill)?.model.change).toBe(cost)
    expect(allocations(study, 'unknown')).toBeNull()
    for (const { closed } of study.models) {
      const { base, model, rows } = allocations(study, closed)!
      expect(model.cost - base.cost).toBeCloseTo(model.change, 1)
      expect(rows.reduce((sum, r) => sum + r.received, 0)).toBeCloseTo(base.volume, 2)
      expect(rows.every((r) => r.received <= r.cap + 0.001)).toBe(true)
      if (closed) expect(rows.find((r) => r.id === closed)?.received).toBe(0)
      for (const point of study.points) {
        const shipped = (flows: typeof base.flows) =>
          flows.reduce((sum, f) => sum + (f.block === point.id ? f.m3 : 0), 0)
        expect(shipped(model.flows)).toBeCloseTo(shipped(base.flows), 2)
      }
      expect(
        model.flows.every(
          (f) => study.points.some((p) => p.id === f.block) && rows.some((r) => r.id === f.facility) && f.potential > 0,
        ),
      ).toBe(true)
    }
  })
})
