import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import {
  cohorts,
  estimate,
  exceeds,
  footprint,
  ha,
  plannedIn,
  matchingSnapshots,
  orders,
  projectClearing,
  reference,
  type Basin,
} from './model'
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
it('offers only intersecting snapshots and keeps nested units alongside the whole watershed', () => {
  const rectangle = (x: number, y: number): GeoJSON.Polygon => ({
    type: 'Polygon',
    coordinates: [
      [
        [x, y],
        [x + 0.008, y],
        [x + 0.008, y + 0.004],
        [x, y + 0.004],
        [x, y],
      ],
    ],
  })
  const pg = rectangle(-122.03, 54.395)
  const quesnel = rectangle(-122.641, 53.006)
  expect(matchingSnapshots(basins, pg).map((b) => b.ref)).toEqual(['001', '001-2'])
  expect(matchingSnapshots(basins, quesnel).map((b) => b.name)).toEqual(['Quesnel · Bouchie Creek'])
  expect(matchingSnapshots(basins, geometry)).toEqual([])
  const both: GeoJSON.MultiPolygon = { type: 'MultiPolygon', coordinates: [pg.coordinates, quesnel.coordinates] }
  const matches = matchingSnapshots(basins, both)
  expect(matches).toHaveLength(3)
  expect(footprint(matches[2], both)?.ha).toBeCloseTo(ha(quesnel), 5)
})
it('ages history up to the scheduled cut, then recovers the new cut from that year', () => {
  const rows = cohorts([{ year: 2016, geometry, kind: 'harvest' }])
  const basin = { name: 'test', ha: ha(geometry), geometry, rows }
  const settings = { years: 40, fire: 100, proposal: 0 }
  const mapped = footprint(basin, geometry)
  const forecast = projectClearing(basin, settings, mapped, 2036)
  expect(forecast.valid).toBe(true)
  expect(forecast.now.year).toBe(2036)
  expect(forecast.now.before).toBeCloseTo(50)
  expect(forecast.now.percent).toBeCloseTo(100)
  expect(forecast.rows[2].year).toBe(2046)
  expect(forecast.rows[2].percent).toBeCloseTo(75)
  expect(projectClearing(basin, settings, mapped, 2011).year).toBe(2026)
  expect(projectClearing(basin, settings, mapped).now.before).toBeCloseTo(75)
  expect(projectClearing(basin, settings, { ha: 0, shares: [] }, 2036).valid).toBe(false)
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

it('adds the plan’s other cuts in the basin from their own years, and drops the ones outside it', () => {
  const basin: Basin = { name: 'Basin', ha: ha(geometry), geometry, rows: [] }
  const strip = (west: number): GeoJSON.Polygon => ({
    type: 'Polygon',
    coordinates: [
      [
        [west, 53],
        [west + 0.002, 53],
        [west + 0.002, 53.01],
        [west, 53.01],
        [west, 53],
      ],
    ],
  })
  const planned = plannedIn(basin, [
    { name: 'Now', year: 2028, geometry: strip(-122) },
    { name: 'Later', year: 2038, geometry: strip(-121.996) },
    { name: 'Elsewhere', year: 2028, geometry: strip(-121.9) },
  ])
  expect(planned.map((cut) => cut.name)).toEqual(['Now', 'Later'])
  const own = footprint(basin, strip(-121.992))
  const project = (others: typeof planned) =>
    projectClearing(basin, { years: 40, fire: 100, proposal: 0 }, own, 2028, others)
  expect(project([]).now.before).toBe(0)
  const { now, rows } = project(planned)
  expect(now.before).toBeCloseTo(20, 0)
  expect(now.percent).toBeCloseTo(40, 0)
  // Ten years on, the first two have a quarter recovered and the later cut is at full effect.
  expect(rows.find((r) => r.year === 2038)!.percent).toBeCloseTo(50, 0)
})
