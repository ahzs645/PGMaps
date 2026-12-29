import { describe, expect, it } from 'vitest'
import { findTrees, type Grid } from './detect'
import { compare, matchTrees } from './match'
import { numberTrees } from './numbers'

/** Round-topped crowns on flat ground. */
function stand(trees: { x: number; y: number; height: number; radius: number }[], side = 60): Grid {
  const cells = new Float32Array(side * side)
  for (let i = 0; i < cells.length; i++)
    for (const { x, y, height, radius } of trees) {
      const far = Math.hypot((i % side) + 0.5 - x, Math.floor(i / side) + 0.5 - y)
      if (far <= radius) cells[i] = Math.max(cells[i], height * (1 - (far / radius) ** 2 / 2))
    }
  return { width: side, height: side, cells }
}
const open = new Uint8Array(3600)
const [oak, ash, fir] = [
  { x: 15.5, y: 15.5, height: 12, radius: 4 },
  { x: 40.5, y: 20.5, height: 8, radius: 3 },
  { x: 30.5, y: 45.5, height: 22, radius: 4 },
]

describe('tree change', () => {
  it('finds each crown once, with its height and about its width', () => {
    const found = findTrees(stand([oak, ash, fir]), open)
    expect(found.map(({ x, y }) => [x, y])).toEqual([
      [15.5, 15.5],
      [40.5, 20.5],
      [30.5, 45.5],
    ])
    expect(found[0].height).toBeCloseTo(12)
    expect(found[0].width).toBeGreaterThan(6.5)
    expect(found[0].width).toBeLessThan(8.5)
  })
  it('counts nothing on a roof, or at the edge of the survey', () => {
    const grid = stand([oak, { ...ash, x: 0.5 }])
    const roof = new Uint8Array(3600)
    roof.fill(1, 0, 60 * 30)
    expect(findTrees(grid, roof)).toEqual([])
    expect(findTrees(grid, open)).toHaveLength(1)
  })
  it('tells a felled tree and a new one from a top that moved', () => {
    const before = stand([oak, ash])
    const after = stand([{ ...oak, x: 17.5, height: 13 }, fir])
    const fates = compare(
      { trees: findTrees(before, open), grid: before },
      { trees: findTrees(after, open), grid: after },
    ).map(({ fate }) => fate)
    expect(fates).toEqual(['standing', 'gone', 'new'])
  })
  it('does not call a tree gone where the canopy still stands, or where nobody looked', () => {
    const before = stand([oak])
    const trees = findTrees(before, open)
    const blind = { ...before, cells: before.cells.map(() => NaN) }
    for (const grid of [before, blind])
      expect(compare({ trees, grid: before }, { trees: [], grid })[0].fate).toBe('unclear')
  })
  it('pairs the closest first and uses each tree once', () => {
    const at = (x: number) => ({ x, y: 0, width: 6 })
    expect(matchTrees([at(0), at(2)], [at(2.5)])).toEqual([-1, 0])
  })
  it('keeps a tree’s number when it is built again, and never gives an old one away', () => {
    const at = (x: number) => ({ x, y: 0, width: 4 })
    const first = numberTrees([], [at(0), at(20)], 'a')
    expect(first.numbers).toEqual([1, 2])
    const second = numberTrees(first.ledger, [at(20.6), at(40)], 'b')
    expect(second.numbers).toEqual([2, 3])
    expect(second.ledger[0]).toMatchObject({ number: 1, seen: 'a' })
    expect(numberTrees(second.ledger, [at(0.5)], 'c').numbers).toEqual([1])
  })
})
