import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { cohorts, estimate, exceeds, footprint, ha, orders, reference, type Basin } from './model'
const basins: Basin[] = JSON.parse(readFileSync(new URL('./basins.json', import.meta.url), 'utf8'))
const geometry: GeoJSON.Polygon = {
  type: 'Polygon',
  coordinates: [
    [
      [-122, 53],
      [-121.99, 53],
      [-121.99, 53.01],
      [-122, 53.01],
      [-122, 53],
    ],
  ],
}
it('reproduces the independent Albers snapshot summaries', () => {
  const expected = [10.417409, 11.457976, 12.123016, 6.204392, 0]
  expect(basins).toHaveLength(expected.length)
  basins.forEach((b, i) => {
    expect(estimate(b, 40, 100, 0, 0).before).toBeCloseTo(expected[i], 5)
    expect(estimate(b, 40, 100, 0, 40).before).toBe(0)
    expect(b.rows.reduce((sum, r) => sum + r.ha, 0)).toBeLessThan(b.ha)
  })
  expect(basins[0].ha).toBeCloseTo(41482.98, 2)
  expect(basins[3].ha).toBeCloseTo(8119.45, 2)
})
it('uses the latest disturbance once and replaces its residual ECA when reharvested', () => {
  const rows = cohorts([
    { year: 2011, geometry, kind: 'harvest' },
    { year: 2016, geometry, kind: 'fire' },
    { year: 2016, geometry, kind: 'fire' },
  ])
  expect(rows).toHaveLength(1)
  const basin = { name: 'test', ha: ha(geometry), geometry, rows }
  const mapped = footprint(basin, geometry)!
  const result = estimate(basin, 40, 50, mapped.ha, 0, mapped)
  expect(result.before).toBeCloseTo(37.5)
  expect(result.percent).toBeCloseTo(100)
  expect(estimate(basin, 40, 50, mapped.ha, 10, mapped).percent).toBeCloseTo(75)
  expect(footprint(basins[0], geometry)?.ha).toBe(0)
})
it('keeps the signed order comparators and headwater limits separate', () => {
  expect(exceeds(25, 25, reference('001')!.strict)).toBe(true)
  expect(exceeds(30, 30, reference('022')!.strict)).toBe(false)
  expect(reference('001-2')?.limit).toBe(30)
  expect(reference('001-1')).toBeUndefined()
  expect(reference('023-7')?.limit).toBe(19)
  expect(reference()).toBeUndefined()
  expect(orders.find((o) => o.id === '021')?.group).toEqual([[6, 7, 8], 25])
})
