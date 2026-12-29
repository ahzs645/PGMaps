import { describe, expect, it } from 'vitest'
import { seededRandom } from '../seededRandom'
import { dropWires } from './wires'

const size = { width: 160, height: 160 }
const flat = () => new Float32Array(size.width * size.height)
const crown = (cells: Float32Array, x: number, y: number, top: number, radius: number) => {
  for (let row = 0; row < size.height; row++)
    for (let column = 0; column < size.width; column++) {
      const from = Math.hypot(column - x, row - y)
      if (from > radius) continue
      const i = row * size.width + column
      cells[i] = Math.max(cells[i], top * (1 - (0.5 * from) / radius))
    }
}
/** Two wires 3 m apart, falling 4 in 10 across the grid, with a gap every few metres. */
const line = (cells: Float32Array, top = 11) => {
  for (let x = 0; x < size.width; x++)
    for (const y of [30, 33]) if (x % 5 !== y % 5) cells[(y + Math.round(x * 0.4)) * size.width + x] = top
}
/** Cells left standing in the block itself: the builder looks 40 m further out. */
const count = (cells: ArrayLike<number>) =>
  Array.from(cells).filter((value, i) => {
    const [x, y] = [i % size.width, Math.floor(i / size.width)]
    return value > 0 && Math.min(x, y, size.width - 1 - x, size.height - 1 - y) >= 40
  }).length

/** Leaves stop most of the laser, and wires let most of it by. */
const survey = (cells: Float32Array, high = 0.9) => ({ cells, high: new Float32Array(cells.length).fill(high) })

describe('dropWires', () => {
  it('takes a broken line away, and leaves the trees under and beside it', () => {
    const trees = flat()
    crown(trees, 80, 63, 7, 4)
    crown(trees, 60, 100, 15, 5)
    const both = trees.slice()
    line(both)
    const [cleared] = dropWires([survey(both)], size)
    // The smallest crown the build keeps is 4 square metres.
    expect(count(cleared.map((value, i) => (trees[i] === 0 ? value : 0)))).toBeLessThan(4)
    expect(cleared[100 * size.width + 60]).toBe(15)
    expect(cleared[63 * size.width + 80]).toBeGreaterThan(4)
    expect(Math.max(...cleared)).toBe(15)
  })
  it('clears a wire from both surveys when only one of them shows its line', () => {
    const [whole, part] = [flat(), flat()]
    line(whole)
    part[62 * size.width + 81] = 11
    part[62 * size.width + 82] = 11
    expect(dropWires([survey(whole), survey(part)], size).map(count)).toEqual([0, 0])
  })
  it('tells a bundle of wires 4 m across from a hedge', () => {
    const row = flat()
    for (let x = 0; x < size.width; x++) for (let y = 80; y < 84; y++) row[y * size.width + x] = 9
    expect(count(dropWires([survey(row, 0.3)], size)[0])).toBe(0)
    expect(dropWires([survey(row)], size)[0]).toEqual(row)
  })
  it('keeps small trees, rows of trees, and woods', () => {
    const cells = flat()
    crown(cells, 50, 50, 8, 1.2)
    for (let x = 5; x < 160; x += 5) crown(cells, x, 60, 9, 2)
    const random = seededRandom(3)
    for (let i = 0; i < 550; i++)
      crown(cells, random() * 160, 70 + random() * 90, 10 + random() * 12, 1.5 + random() * 2)
    expect(dropWires([survey(cells)], size)[0]).toEqual(cells)
  })
})
