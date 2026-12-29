import { describe, expect, it } from 'vitest'
import { markShapes, type Shape } from './mask'

const marked = (shape: Shape, reach: number) => {
  const mask = new Uint8Array(100)
  markShapes(mask, { width: 10, height: 10 }, [shape], reach)
  return Array.from({ length: 10 }, (_, row) => mask.slice(row * 10, row * 10 + 10).join(''))
}
const square = (from: number, to: number): [number, number][] => [
  [from, from],
  [to, from],
  [to, to],
  [from, to],
  [from, from],
]

describe('markShapes', () => {
  it('fills an outline, leaves its hole, and clips it to the grid', () => {
    const rows = marked({ lines: [square(2, 20), square(4, 6)], filled: true }, 0)
    expect(rows[1]).toBe('0000000000')
    expect(rows[2]).toBe('0011111111')
    expect(rows[4]).toBe('0011001111')
    expect(rows[9]).toBe('0011111111')
  })
  it('reaches out from an edge, a line and a single point', () => {
    expect(marked({ lines: [square(4, 6)], filled: true }, 1)[3]).toBe('0001111000')
    expect(
      marked(
        {
          lines: [
            [
              [0, 5],
              [10, 5],
            ],
          ],
          filled: false,
        },
        0.6,
      )
        .map((row) => row[0])
        .join(''),
    ).toBe('0000110000')
    expect(marked({ lines: [[[5.5, 5.5]]], filled: false }, 1)[5]).toBe('0000111000')
  })
})
