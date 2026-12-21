import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ratioOfMeans, ropeVerdict, type PlotPair } from './ratioOfMeans'
import { studentTCdf, studentTQuantile } from './studentT'

describe('studentTQuantile', () => {
  it("matches R's qt(0.975, df)", () => {
    // R 4.x: qt(0.975, c(1, 2, 7, 30, 79, 97, 1000))
    const want: [number, number][] = [
      [1, 12.70620474],
      [2, 4.30265273],
      [7, 2.36462425],
      [30, 2.04227246],
      [79, 1.99045021],
      [97, 1.98472319],
      [1000, 1.96233908],
    ]
    for (const [df, q] of want) expect(studentTQuantile(0.975, df)).toBeCloseTo(q, 7)
    expect(studentTQuantile(0.025, 7)).toBeCloseTo(-2.36462425, 7)
    expect(studentTCdf(2.36462425, 7)).toBeCloseTo(0.975, 9)
    expect(studentTQuantile(0.975, 0)).toBeNaN()
  })
})

describe('ratioOfMeans', () => {
  it('works a small sample by hand', () => {
    // ȳ = 110, x̄ = 100, ROM = 1.1; residuals y − 1.1x = −10, 0, 10, 0 → Σ = 200;
    // var = 200 / (4 · 3 · 100²) = 1/600; t(0.975, 3) = 3.18244631.
    const pairs: PlotPair[] = [
      { ground: 100, inventory: 100 },
      { ground: 110, inventory: 100 },
      { ground: 120, inventory: 100 },
      { ground: 110, inventory: 100 },
    ]
    const r = ratioOfMeans(pairs)!
    expect(r.rom).toBeCloseTo(1.1, 12)
    expect(r.variance).toBeCloseTo(1 / 600, 12)
    const half = 3.18244631 * Math.sqrt(1 / 600)
    expect(r.ci95![0]).toBeCloseTo(1.1 - half, 7)
    expect(r.ci95![1]).toBeCloseTo(1.1 + half, 7)
    expect(r.differsFromOne).toBe('N')
    expect(r.rope).toBe('I')
    expect(r.reported).toBe(false)
  })

  it('counts n by ground values and takes each mean over its own values, as react.R does', () => {
    const r = ratioOfMeans([
      { ground: 10, inventory: 10 },
      { ground: null, inventory: 30 },
      { ground: 20, inventory: null },
      { ground: 30, inventory: 20 },
    ])!
    expect(r.n).toBe(3)
    expect(r.groundMean).toBe(20)
    expect(r.inventoryMean).toBe(20)
    expect(ratioOfMeans([{ ground: 1, inventory: 0 }])).toBeNull()
    expect(ratioOfMeans([{ ground: 1, inventory: 2 }])!.ci95).toBeNull()
  })

  it('reads the ROPE as the source does', () => {
    expect(ropeVerdict([1.12, 1.3])).toBe('Y')
    expect(ropeVerdict([0.7, 0.85])).toBe('Y')
    expect(ropeVerdict([0.95, 1.05])).toBe('N')
    expect(ropeVerdict([0.95, 1.2])).toBe('I')
    expect(ropeVerdict([0.8, 1.2])).toBe('I')
    expect(ropeVerdict([0.97, 1.04], { lower: 0.95, upper: 1.05 })).toBe('N')
  })

  it("reproduces an independent run of react.R's formulas on the repository's Prince George TSA plots", () => {
    const fixture = JSON.parse(
      readFileSync(new URL('./fixtures/mature-inventory-prince-george.json', import.meta.url), 'utf8'),
    ) as {
      pairs: Record<string, [number | null, number | null][]>
      reference: { design: string; n: number; inv: number; grd: number; rom: number; l95: number; u95: number }[]
    }
    for (const ref of fixture.reference) {
      const pairs = fixture.pairs[ref.design].map(([ground, inventory]) => ({ ground, inventory }))
      const r = ratioOfMeans(pairs)!
      expect(r.n).toBe(ref.n)
      // The fixture's pairs are rounded to 0.001 m³/ha; the reference used the full values.
      expect(r.groundMean).toBeCloseTo(ref.grd, 3)
      expect(r.inventoryMean).toBeCloseTo(ref.inv, 3)
      expect(r.rom).toBeCloseTo(ref.rom, 5)
      expect(r.ci95![0]).toBeCloseTo(ref.l95, 5)
      expect(r.ci95![1]).toBeCloseTo(ref.u95, 5)
    }
    const [grid, phase2] = fixture.reference.map((ref) =>
      ratioOfMeans(fixture.pairs[ref.design].map(([ground, inventory]) => ({ ground, inventory }))),
    )
    expect([grid!.rope, phase2!.rope]).toEqual(['I', 'I'])
    expect([grid!.differsFromOne, phase2!.differsFromOne]).toEqual(['N', 'Y'])
  })
})
