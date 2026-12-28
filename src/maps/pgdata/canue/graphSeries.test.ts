import { describe, expect, it } from 'vitest'
import { histogramFigure } from '@/lib/analysisFigures'
import { canueGraphSeries } from './graphSeries'

const rows = (values: (number | undefined)[]) =>
  values.map((value, i) => ({
    boundaryId: String(i),
    boundaryName: 'Area ' + i,
    values: value === undefined ? ({} as Record<string, number>) : { pm: value },
  }))

describe('CANUE distribution by area', () => {
  it('keeps empty ranges, small counts and the last value in the same bins as the report', () => {
    const counts = [154, 33, 22, 10, 5, 2, 0, 2, 0, 1]
    const values = counts.flatMap((count, i) => Array<number>(count).fill(i + 0.5))
    values[0] = 0
    values[values.length - 1] = 10
    const { distribution } = canueGraphSeries(rows(values), 'pm')!
    expect(distribution.binned).toBe(229)
    expect(distribution.bins.map((b) => b.count)).toEqual(counts)
    const marker = { value: 1.5, label: 'Selected area' }
    const report = histogramFigure(distribution, 'PM2.5', 'Areas', [marker], () => '#16a34a')
    expect(report.bins.map((b) => b.count)).toEqual(counts)
    expect(report.markers).toEqual([marker])
    expect(report.bins[6]).toEqual({ from: 6, to: 7, count: 0, color: '#16a34a' })
  })
  it('keeps real zeros and ignores missing or non-finite values in the ranking and mean', () => {
    const { distribution, points } = canueGraphSeries(rows([undefined, NaN, 0, 6, Infinity]), 'pm')!
    expect(distribution).toMatchObject({ missing: 3, mean: 3, binned: 2 })
    expect(points.map((p) => p.id)).toEqual(['2', '3'])
    expect(canueGraphSeries(rows([NaN, undefined]), 'pm')).toBeNull()
  })
  it('gives a constant variable a single populated bin', () => {
    const { min, max, distribution } = canueGraphSeries(rows([7, 7, 7]), 'pm')!
    expect(min).toBe(max)
    expect(distribution.bins).toEqual([{ from: 6.5, to: 7.5, count: 3 }])
  })
})
