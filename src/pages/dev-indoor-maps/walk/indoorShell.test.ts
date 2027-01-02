import { describe, expect, it } from 'vitest'
import { type Face, openWalls } from './indoorShell'

/** An upright sheet along x, `z` south of the middle, as the drawing gives one: its corners and its rectangle. */
const upright = (material: string, z: number, [from, to]: number[], [low, high]: number[]): Face => ({
  material,
  shape: [
    [from, low, z],
    [to, low, z],
    [to, high, z],
    [from, high, z],
  ],
  way: [1, 0],
  off: z,
  from,
  to,
  low,
  high,
  drop: 0,
})
const sizeOf = (shapes: readonly Face['shape'][]) =>
  shapes.reduce((sum, shape) => {
    const twice = shape.reduce((all, [x, y], i) => {
      const [u, v] = shape[(i + 1) % shape.length]
      return all + x * v - u * y
    }, 0)
    return sum + Math.abs(twice) / 2
  }, 0)

describe('the wall behind a small window', () => {
  const pane = upright('blue-glass', 20, [10, 10.8], [1, 2])
  const left = (face: Face) => sizeOf(openWalls([face, pane], 0, 3)[0])

  it('opens, and so does the board that the frame is drawn as', () => {
    expect(left(upright('block', 20.1, [8, 12], [0, 3]))).toBeCloseTo(12 - 0.8)
    expect(left(upright('white-frame', 20.05, [9.9, 10.9], [0.9, 2.1]))).toBeCloseTo(1.2 - 0.8)
  })
  it('keeps its bars: one before the pane, and a wide one that the pane goes on past', () => {
    expect(left(upright('white-frame', 20.05, [9.9, 10.9], [1.45, 1.55]))).toBeCloseTo(0.1)
    expect(left(upright('white-frame', 20.05, [9.9, 10.9], [1.4, 1.7]))).toBeCloseTo(0.3)
  })
  it('opens where the board is measured a little turned, far from the middle of the campus', () => {
    // A twentieth of a degree, 200 m out, is 17 cm along the wall.
    const turn = (0.05 * Math.PI) / 180
    const way: [number, number] = [Math.cos(turn), Math.sin(turn)]
    const far = upright('blue-glass', 200, [10, 10.8], [1, 2])
    const shape = upright('white-frame', 200, [9.9, 10.9], [0.9, 2.1]).shape
    const along = shape.map(([x, , z]) => x * way[0] + z * way[1])
    const board: Face = {
      ...upright('white-frame', 200, [9.9, 10.9], [0.9, 2.1]),
      way,
      off: 200 * way[0] - 10.4 * way[1],
      from: Math.min(...along),
      to: Math.max(...along),
    }
    expect(board.from - 9.9).toBeGreaterThan(0.15)
    expect(sizeOf(openWalls([board, far], 0, 3)[0])).toBeCloseTo(1.2 - 0.8, 1)
  })
})
