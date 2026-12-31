import { routeSurface } from '../../src/lib/watershed/flow'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cutCrossings, streamMask, type CrossingEdit } from '../../src/lib/watershed/conditioning'
import type { SurfaceGrid } from '../../src/lib/watershed/surfaceGrid'

test('ArcGIS accumulation excludes the receiving cell at both thresholds', () => {
  for (const n of [1000, 20000]) {
    const areas = Float64Array.of(0, 4, 4 * n, 4 * (n + 1))
    assert.deepEqual([...streamMask(areas, 2, n)], [0, 0, 0, 1])
  }
})

test('2 m buffer, missing terrain, overlapping edits and unchanged input', () => {
  const grid: SurfaceGrid = { origin: [0, 6], width: 7, height: 7, cellM: 1, values: new Float64Array(49).fill(10) }
  grid.values[24] = NaN
  grid.values[23] = 5
  const a: CrossingEdit = {
    id: 'a',
    line: [
      [3, 5],
      [3, 1],
    ],
    source: 'inventory',
    downstreamM: 8,
  }
  const b: CrossingEdit = {
    id: 'b',
    line: [
      [1, 4],
      [5, 4],
    ],
    source: 'interpreted',
    downstreamM: 7,
  }
  assert.deepEqual([...cutCrossings(grid, [a]).values.slice(21, 28)], [10, 8, 5, NaN, 8, 8, 10])
  assert.deepEqual(cutCrossings(grid, [a, b]), cutCrossings(grid, [b, a]))
  assert.equal(grid.values[22], 10)
  assert.equal(routeSurface(cutCrossings(grid, [a])).accumulation[24], 0)
  assert.throws(() => cutCrossings(grid, [{ ...a, downstreamM: NaN }]))
})
