import { expect, it } from 'vitest'
import { buck, exampleSorts } from './bucking'
const t = { species: 'PLI', bec: 'SBS', heightM: 32.55, dbhCm: 40 }
it('conserves merchantable volume and accounts for trim and product value', () => {
  for (const d of [5, 12, 20, 30, 60]) {
    const r = buck({ ...t, dbhCm: d })!
    expect(r.paid + r.trim + r.residual).toBeCloseTo(r.merchantableM3, 10)
    expect(r.logs.reduce((a, b) => a + b.cad, 0)).toBeCloseTo(r.cad, 8)
    expect(r.logs.reduce((a, b) => a + b.trimM3, 0)).toBeCloseTo(r.trim, 10)
    for (const log of r.logs)
      expect(log.smallEndCm).toBeGreaterThanOrEqual(exampleSorts.find((p) => p.sort === log.sort)!.minEndCm)
  }
})
it('chooses the value maximum even when the longest available cut pays poorly', () => {
  const long = { ...exampleSorts[0], cadPerM3: 1 },
    short = exampleSorts[1]
  expect(buck(t, [long])!.logs.length).toBeGreaterThan(0)
  expect(buck(t, [long, short])!.cad).toBe(buck(t, [short])!.cad)
  expect(buck(t, [])!.residual).toBeGreaterThan(0)
})
it('rejects unsupported schedules and preserves missing taper equations', () => {
  expect(() => buck(t, [{ ...exampleSorts[1], trimM: 0.06 }])).toThrow()
  expect(buck({ ...t, bec: '?' })).toBeNull()
})
