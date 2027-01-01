import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { settledValue, testRegistry } from '@/lib/state/testing'
import {
  analyse,
  rates,
  readIntervals,
  selectedIntervals,
  selectionFrom,
  shared,
  summarise,
  type Selection,
} from './analysis'
import { intervalsAtom } from './state/web'

const raw = readFileSync(new URL('./intervals.json', import.meta.url), 'utf-8')
const rows = readIntervals(JSON.parse(raw))
const opening: Selection = { forest: 'conifer', period: 'shared', basis: 'interval' }
const full: Selection = { forest: 'all', period: 'full', basis: 'interval' }

describe('BC tree turnover report', () => {
  it('calculates log rates from tagged stems, preserving real zeros', () => {
    const { mortality, recruitment, turnover } = rates(217, 177, 177, 10)
    expect(mortality).toBeCloseTo(2.03747621, 8)
    expect(recruitment).toBe(0)
    expect(turnover).toBeCloseTo(1.018738105, 8)
    expect(rates(200, 200, 220, 5).recruitment).toBeCloseTo(1.906203596, 8)
  })

  it('matches the independent BC extraction, counting each contributing site once', () => {
    const { totals, byZone, regional } = analyse(rows, full)
    expect(totals).toMatchObject({ units: 266, sites: 1030, intervals: 801, cells: 71 })
    expect(byZone).toHaveLength(8)
    expect(regional.map((r) => r.units)).toEqual([82, 171, 13])
    expect(totals.measures?.mortality).toBeCloseTo(1.0214026, 6)
    expect(totals.measures?.recruitment).toBeCloseTo(0.5505978, 6)
    expect(totals.measures?.turnover).toBeCloseTo(0.853475, 6)
    expect(rows.filter((r) => r.pest)).toHaveLength(137)
    expect(rows.filter((r) => r.midpoint >= 1970 && r.midpoint < 2000)).toHaveLength(672)
    expect(Math.max(...rows.map((r) => r.end))).toBe(2019)
    expect(Math.max(...rows.map((r) => r.midpoint))).toBe(2009.5)
    expect(new Set(rows.filter((r) => r.sites === 1).map((r) => r.unit)).size).toBe(8)
    for (const [forest, units, intervals] of [
      ['conifer', 234, 710],
      ['mixed', 27, 77],
      ['broadleaf', 5, 14],
    ] as const) {
      expect(analyse(rows, { ...full, forest }).totals).toMatchObject({ units, intervals })
    }
  })

  it('uses the boreal conifer midpoint range inclusively and retains whole intervals', () => {
    const midpoints = rows.filter((r) => r.forest === 'conifer' && r.zone === 'BWBS').map((r) => r.midpoint)
    expect(shared).toEqual({ first: Math.min(...midpoints), last: Math.max(...midpoints) })
    const report = analyse(rows, opening)
    expect(report.totals).toMatchObject({ sites: 885, units: 223, intervals: 311, cells: 64 })
    expect(report.regional.map((r) => [r.region, r.units, r.intervals])).toEqual([
      ['Coastal', 70, 87],
      ['Interior', 142, 202],
      ['Boreal', 11, 22],
    ])
    expect(
      report.regional.map(({ measures: r }) => [r!.mortality, r!.recruitment, r!.turnover].map((n) => n.toFixed(4))),
    ).toEqual([
      ['1.2802', '0.0661', '0.8228'],
      ['0.8134', '0.7031', '0.7848'],
      ['0.6235', '0.9238', '0.8511'],
    ])
    expect(report.regional[0].measures?.balance).toBeCloseTo(1283.94618, 5)
    expect(report.regional[2].measures?.temperature).toBeCloseTo(0.169964, 5)
    expect(report.intervals.some((r) => r.start < shared.first)).toBe(true)
    expect(report.intervals.some((r) => r.end > shared.last)).toBe(true)
  })

  it('groups interior conifer intervals by water balance before calculating medians', () => {
    const { negative, nonnegative, overlap } = analyse(rows, opening).interiorBalance!
    expect(overlap).toBe(8)
    expect(negative).toMatchObject({ units: 52, intervals: 65, cells: 14 })
    expect(nonnegative).toMatchObject({ units: 98, intervals: 137, cells: 29 })
    expect(negative.measures?.recruitment).toBeCloseTo(0.551077, 5)
    expect(nonnegative.measures?.recruitment).toBeCloseTo(0.802317, 5)
    expect(negative.measures?.mortality).toBeCloseTo(0.809066, 5)
    expect(nonnegative.measures?.mortality).toBeCloseTo(0.81518, 5)
    const byUnit = analyse(rows, { ...opening, basis: 'unit' }).interiorBalance!
    expect(byUnit.negative.measures?.recruitment).toBeCloseTo(0.597026, 5)
    expect(byUnit.nonnegative.measures?.recruitment).toBeCloseTo(0.774123, 5)
    expect(analyse(rows, { ...opening, period: 'full' }).interiorBalance?.negative.intervals).toBe(165)
    expect(analyse(rows, full).interiorBalance).toBeNull()
  })

  it('compares medians of unit medians without changing interval data or deriving turnover from regional rates', () => {
    const equal = { ...opening, basis: 'unit' } as const
    expect(selectedIntervals(rows, equal)).toEqual(selectedIntervals(rows, opening))
    const { regional } = analyse(rows, equal)
    expect(regional.map((r) => r.measures?.turnover.toFixed(4))).toEqual(['0.8337', '0.7785', '0.8820'])
    const coast = regional[0].measures!
    expect(coast.turnover).not.toBeCloseTo((coast.mortality + coast.recruitment) / 2)
  })

  it('shows where the interior comparison changes with weighting and checks the regional interpretation', () => {
    for (const forest of ['conifer', 'all'] as const) {
      for (const period of ['shared', 'full'] as const) {
        const { regional, otherInterior } = analyse(rows, { forest, period, basis: 'interval' })
        const [coast, interior, boreal] = regional.map((r) => r.measures!)
        expect(regional[2]).toMatchObject({ firstSurvey: 1973, lastSurvey: 1997 })
        expect(coast.mortality).toBeGreaterThan(coast.recruitment)
        expect(boreal.mortality).toBeLessThan(boreal.recruitment)
        const alternate = analyse(rows, { forest, period, basis: 'unit' })
        expect(alternate.regional[1].measures).toEqual(otherInterior)
        const flip = interior.mortality > interior.recruitment !== otherInterior!.mortality > otherInterior!.recruitment
        expect(flip).toBe(period === 'full')
      }
    }
  })

  it('keeps an unobserved region distinct from a measured zero', () => {
    const mixed = analyse(rows, { ...opening, forest: 'mixed' })
    expect(mixed.regional[2]).toMatchObject({ region: 'Boreal', units: 0, intervals: 0, measures: null })
    expect(mixed.byZone.some((r) => r.zone === 'BWBS')).toBe(false)
    expect(summarise([rows[0]], 'interval').measures?.recruitment).toBe(0)
    expect(selectionFrom('nonsense', '2021', '')).toEqual(opening)
    expect(selectionFrom('all', 'full', null)).toEqual(full)
  })

  it('refuses partial, duplicated and inconsistent data', () => {
    const units = JSON.parse(raw)
    expect(() => readIntervals(units.slice(1))).toThrow('Study units')
    expect(() => readIntervals([...units.slice(0, -1), units[0]])).toThrow('Repeated')
    const first = units[0].intervals[0]
    first.survivors = first.initial + 1
    expect(() => readIntervals(units)).toThrow('Surviving')
    first.survivors = 177
    first.temperature = null
    expect(() => readIntervals(units)).toThrow('temperature')
  })

  it('uses one data read, reports an error on failure and can retry', async () => {
    let asks = 0
    const registry = testRegistry({
      dataFiles: {
        json: async (path) => {
          expect(path).toContain('intervals.json')
          if (++asks === 1) throw Error('Offline')
          return JSON.parse(raw)
        },
      },
    })
    try {
      await expect(settledValue(registry, intervalsAtom)).rejects.toThrow('Offline')
      registry.refresh(intervalsAtom)
      expect(await settledValue(registry, intervalsAtom)).toHaveLength(801)
      expect(await settledValue(registry, intervalsAtom)).toHaveLength(801)
      expect(asks).toBe(2)
    } finally {
      registry.dispose()
    }
  })
})
