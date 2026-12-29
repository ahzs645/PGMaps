import { describe, expect, it } from 'vitest'
import { behindBuildings, eyeOf } from './behindBuildings'

const metre = 1 / 64
/** A flat roof 8 m up over 10 to 20 m each way. */
const roof = new Float32Array(
  [
    [10, 10],
    [20, 10],
    [20, 20],
    [10, 10],
    [20, 20],
    [10, 20],
  ].flatMap(([x, y]) => [x * metre, y * metre, 8 * metre, 1, 1, 1]),
)
const behind = behindBuildings(roof, metre)
const sees = (at: number[], eye: number[]) =>
  !behind(
    at.map((v) => v * metre),
    eye.map((v) => v * metre),
  )

describe('a building in front of a place', () => {
  it('covers what is under it from above', () => {
    expect(sees([15, 15, 0], [15, 15, 200])).toBe(false)
    expect(sees([25, 15, 0], [25, 15, 200])).toBe(true)
  })

  it('covers what is behind it from the side', () => {
    expect(sees([15, 22, 0], [15, -100, 100])).toBe(false)
    expect(sees([15, 40, 0], [15, -100, 100])).toBe(true)
    expect(sees([15, 5, 0], [15, -100, 100])).toBe(true)
  })

  it('leaves what is on the roof', () => {
    expect(sees([15, 15, 8], [15, -100, 100])).toBe(true)
  })

  it('is nothing without buildings', () => {
    expect(behindBuildings(new Float32Array(0), metre)([0, 0, 0], [0, 0, 1])).toBe(false)
  })
})

it('finds the camera in a matrix', () => {
  // Looks down from [3, 4, 10], by columns.
  const matrix = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, -1, -1, -6, -8, 9, 10]
  eyeOf(matrix)!.forEach((v, i) => expect(v).toBeCloseTo([3, 4, 10][i], 9))
})
