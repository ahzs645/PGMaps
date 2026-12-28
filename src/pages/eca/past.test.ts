import { expect, test } from 'vitest'
import { estimate, type Basin, type Cohort } from './model'
import { barTop, byDecade, colourOf, COUNT_BANDS, DECADE_BANDS, decades } from './past'

const geometry = { type: 'Polygon' as const, coordinates: [] }
const row = (year: number, kind: string, ha: number): Cohort => ({ year, kind, ha, geometry })
const basin: Basin = {
  name: 'Test',
  ha: 1000,
  geometry,
  rows: [row(2021, 'harvest', 40), row(2016, 'fire', 100), row(2012, 'harvest', 20), row(1985, 'harvest', 60)],
}
const recovery = { years: 40, fire: 50 }

test('the decades add up to the harvest and fire behind the ECA', () => {
  const rows = byDecade(basin, 2028, recovery)
  expect(rows.map((r) => [r.decade, r.harvest, r.fire])).toEqual([
    [2020, 40, 0],
    [2010, 20, 100],
    [1980, 60, 0],
  ])
  const now = estimate(basin, 40, 50, 0, 0, undefined, 2028)
  expect(rows.reduce((sum, r) => sum + r.counts, 0)).toBeCloseTo(now.harvest + now.burn)
  expect(rows[2].counts).toBe(0)
})

test('a colour follows the decade, or what still counts in the year asked about', () => {
  const [recent, fire, , old] = basin.rows
  expect(colourOf(recent, 'decade', 2028, recovery)).toBe(DECADE_BANDS[0].colour)
  expect(colourOf(old, 'decade', 2028, recovery)).toBe(DECADE_BANDS[4].colour)
  const band = (r: Cohort, at: number) =>
    COUNT_BANDS.find((b) => b.colour === colourOf(r, 'counts', at, recovery))!.label
  expect(band(recent, 2028)).toBe('75% or more')
  expect(band(recent, 2050)).toBe('25–50%')
  // Half effect at the start, so never more than half.
  expect(band(fire, 2028)).toBe('25–50%')
  expect(band(old, 2028)).toBe('Recovered')
  expect(band(old, 2024)).toBe('Under 25%')
})

test('the timeline runs from the first event to today, and a bar is scaled to what it shows', () => {
  expect(decades(basin).map((d) => d.label)).toEqual(['1980s', '1990s', '2000s', '2010s', '2020s'])
  expect(decades({ ...basin, rows: [] })).toHaveLength(1)
  expect([barTop([4.98, 3]), barTop([12, 25]), barTop([88])]).toEqual([5, 30, 100])
})
