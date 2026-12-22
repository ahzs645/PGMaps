import { expect, it } from 'vitest'
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { indicators, measureHighGround, measureRoads, snowWeighted } from './ground'
import { ha, type Basin } from './model'

/** Shapes drawn in metres from a corner in the interior. */
const [X, Y] = [1_200_000, 1_000_000]
const at = (x: number, y: number) => albersToLngLat(X + x, Y + y)
const box = (x1: number, y1: number, x2: number, y2: number): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [[at(x1, y1), at(x2, y1), at(x2, y2), at(x1, y2), at(x1, y1)]],
})
const basin = box(0, 0, 4000, 5000)
const stream = { key: 7, line: [at(2000, -500), at(2000, 5500)] }

it('measures roads inside the watershed, beside its streams, and where the two cross', () => {
  const road = [at(-1000, 1000), at(5000, 1000)]
  const roads = measureRoads(basin, [road], [], [stream])
  expect(roads.km).toBeCloseTo(4, 1)
  expect(roads.besideKm).toBeCloseTo(0.2, 1)
  expect(roads.crossings).toBe(1)
})

it('counts a tenure road once where the atlas already has it, and in full where it does not', () => {
  const road = [at(0, 1000), at(4000, 1000)]
  const traced = [at(0, 1005), at(4000, 1005)]
  const alone = [at(0, 3000), at(4000, 3000)]
  expect(measureRoads(basin, [road], [traced], [stream])).toEqual(measureRoads(basin, [road], [], [stream]))
  const both = measureRoads(basin, [road], [traced, alone], [stream])
  expect(both.km).toBeCloseTo(8, 1)
  expect(both.crossings).toBe(2)
})

it('counts one crossing where a road is broken at the stream, and leaves out one past the edge', () => {
  const broken = [
    [at(0, 1000), at(2000, 1000)],
    [at(2000, 1000), at(4000, 1000)],
  ]
  expect(measureRoads(basin, broken, [], [stream]).crossings).toBe(1)
  expect(measureRoads(basin, [[at(1000, 5300), at(3000, 5300)]], [], [stream])).toEqual({
    km: 0,
    besideKm: 0,
    crossings: 0,
  })
})

it('puts the high ground where 60% of the watershed is above it, and shares each cut between the two', () => {
  // The ground rises 1,000 m from south to north.
  const slope = (lng: number, lat: number) => 800 + (lngLatToAlbers(lng, lat)[1] - Y) / 5
  const high = measureHighGround(
    basin,
    [box(0, 0, 1000, 1000), box(0, 3000, 1000, 4000), box(0, 1500, 1000, 2500)],
    slope,
  )!
  expect(high.line).toBeCloseTo(1200, -1)
  expect(high.above[0]).toBe(0)
  expect(high.above[1]).toBe(1)
  expect(high.above[2]).toBeCloseTo(0.5, 1)
  expect(measureHighGround(basin, [basin], (lng, lat) => slope(lng, lat) / 10)).toMatchObject({
    line: null,
    above: [0],
  })
  expect(measureHighGround(basin, [], () => NaN)).toBeNull()
})

it('puts each figure in the protocol’s class, tighter for a sensitive watershed', () => {
  const roads = { km: 20, besideKm: 1, crossings: 13 }
  expect(indicators(roads, 2000, false).map((i) => i.level)).toEqual(['Low', 'Low', 'High'])
  expect(indicators(roads, 2000, true)[0]).toMatchObject({ value: 1, level: 'Moderate' })
})

it('counts clearing on high ground 1.5 times, and the rest as it is', () => {
  const cut = (y1: number, y2: number) => box(0, y1, 1000, y2)
  const row = (year: number, y1: number, y2: number) => ({
    year,
    kind: 'harvest' as const,
    geometry: cut(y1, y2),
    ha: ha(cut(y1, y2)),
  })
  const area = ha(basin)
  const watershed: Basin = {
    name: 'Slope',
    ha: area,
    geometry: basin,
    rows: [row(2026, 0, 1000), row(2026, 3000, 4000)],
  }
  const scenario = { basin: watershed, settings: { years: 40, fire: 100 }, proposal: 0, planned: [] }
  const high = { lowest: 800, highest: 1800, line: 1200, above: [0, 1] }
  const share = (100 * watershed.rows[0].ha) / area
  // One cut below the line, one the same size above it.
  expect(snowWeighted(scenario, 2026, high, () => 0).before).toBeCloseTo(share * 2.5, 1)
  // With no high ground the figure is the plain one.
  expect(snowWeighted(scenario, 2026, { ...high, line: null, above: [0, 0] }, () => 0).before).toBeCloseTo(share * 2, 1)
  // Half recovered in 20 years, weighted or not.
  expect(snowWeighted(scenario, 2046, high, () => 0).before).toBeCloseTo(share * 1.25, 1)
})
