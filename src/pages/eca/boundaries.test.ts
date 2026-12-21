import { readFileSync } from 'node:fs'
import { importBlocks } from '../block-planning/imports'
import { samplePlan } from '../block-planning/plan'
import { expect, it } from 'vitest'
import { matchBoundary, aggregateBoundaries, type BoundaryFeature } from './boundaries'
import { orders, ha } from './model'
const order = orders.find((o) => o.id === '023')!
function polygon(i: number): GeoJSON.Polygon {
  const a = -122 + i / 100
  const b = -122 + (i + 1) / 100
  return {
    type: 'Polygon',
    coordinates: [
      [
        [a, 53],
        [b, 53],
        [b, 53.01],
        [a, 53.01],
        [a, 53],
      ],
    ],
  }
}
function unit(i: number, act = 'FRPA'): BoundaryFeature {
  return {
    type: 'Feature',
    geometry: polygon(i),
    properties: { FSW_TAG: 'f-7-023', UNIT_NUMBER: String(i), LEGISLATION_ACT_NAME: act },
  }
}
const parts = Array.from({ length: 9 }, (_, i) => unit(i + 1))
it('filters non-forestry geometry and never treats a missing unit as the watershed', () => {
  const match = (f: BoundaryFeature) => matchBoundary(polygon(7), 'Fisheries sensitive', f)
  expect(match(unit(7, 'OGAA'))).toEqual([])
  expect(match(unit(6))).toEqual([])
  expect(match(unit(7, ' FRPA'))[0].ref).toBe('023-7')
  const f = unit(7)
  f.properties.UNIT_NUMBER = ' '
  expect(match(f)[0].ref).toBeUndefined()
})
it('assembles only complete, intersecting reporting areas, independent of feature order', () => {
  const [whole, group] = aggregateBoundaries(polygon(7), order, [unit(7, 'OGAA'), ...parts].reverse())
  expect(whole.ref).toBe('023')
  expect(group.ref).toBe('023-group')
  expect(ha(whole.geometry) / ha(group.geometry)).toBeCloseTo(3, 3)
  expect(aggregateBoundaries(polygon(2), order, parts)).toHaveLength(1)
  expect(() => aggregateBoundaries(polygon(7), order, parts.slice(1))).toThrow(/Incomplete/)
  expect(() => aggregateBoundaries(polygon(7), order, [unit(2), ...parts.slice(1)])).toThrow(/Incomplete/)
})

it('loads each practice rectangle in the block planner at its measured size', () => {
  for (const [file, area] of [
    ['anzac-unit-7', 0.713798],
    ['horsefly-molybdenite', 0.7617207],
    ['bivouac-unit-1', 0.71115648],
    ['quesnel-fish-habitat', 0.474893],
  ] as const) {
    const data = JSON.parse(
      readFileSync(new URL('../../../public/examples/eca/' + file + '.geojson', import.meta.url), 'utf8'),
    )
    const { plan, added } = importBlocks(samplePlan(), data, file)
    const block = plan.blocks.find((b) => b.id === added[0])!
    expect(block.name).toMatch(/^Test footprint/)
    expect(ha(block.shapes[0].geometry)).toBeCloseTo(area, 4)
  }
})
it('requires both Bivouac units and the exact Horsefly unit name', () => {
  const [a, b] = [unit(1), unit(2)]
  a.properties.FSW_TAG = b.properties.FSW_TAG = 'f-7-010'
  const order = orders.find((o) => o.id === '010')!
  expect(aggregateBoundaries(polygon(2), order, [a, b])[0].ref).toBe('010-group')
  expect(() => aggregateBoundaries(polygon(2), order, [b])).toThrow(/Incomplete/)
  const f = unit(2)
  Object.assign(f.properties, { FSW_TAG: 'f-5-001', UNIT_NUMBER: '22a', LOCAL_NAME: 'Upper Tisdall Creek' })
  const match = () => matchBoundary(polygon(2), 'Fisheries sensitive', f)[0].ref
  expect(match()).toBe('horsefly-22a')
  f.properties.UNIT_NUMBER = '22b'
  expect(match()).toBeUndefined()
})
