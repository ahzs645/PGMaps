import { describe, expect, it } from 'vitest'
import { discMaxFilter, discRowHalfWidths } from './discMax'

/** Every cell centre within the radius, tested one by one: what the filter must equal. */
function bruteForce(values: Float64Array, width: number, height: number, cellM: number, radiusM: number) {
  const out = new Float64Array(width * height).fill(-Infinity)
  const reach = Math.ceil(radiusM / cellM) + 1
  for (let r = 0; r < height; r++)
    for (let c = 0; c < width; c++)
      for (let dr = -reach; dr <= reach; dr++)
        for (let dc = -reach; dc <= reach; dc++) {
          const rr = r + dr,
            cc = c + dc
          if (rr < 0 || cc < 0 || rr >= height || cc >= width) continue
          if (Math.hypot(dr * cellM, dc * cellM) > radiusM + 1e-9) continue
          const v = values[rr * width + cc]
          if (Number.isFinite(v) && v > out[r * width + c]) out[r * width + c] = v
        }
  return out
}

describe('disc maximum filter', () => {
  it('has the rows of a disc', () => {
    expect(discRowHalfWidths(4, 15)).toEqual([2, 3, 3, 3, 3, 3, 2]) // 45 cells
    expect(discRowHalfWidths(5, 15)).toEqual([0, 2, 2, 3, 2, 2, 0])
    expect(discRowHalfWidths(10, 5)).toEqual([0])
  })

  it.each([
    [37, 23, 4, 15],
    [23, 37, 5, 15],
    [40, 40, 1, 7.5],
    [1, 12, 2, 6],
    [12, 1, 2, 6],
    [9, 9, 3, 0],
  ])('equals brute force on a %i × %i grid, %i m cells, %i m radius, holes included', (w, h, cellM, radiusM) => {
    let seed = w * 131 + h
    const values = new Float64Array(w * h)
    for (let i = 0; i < values.length; i++) {
      seed = (seed * 1103515245 + 12345) % 2147483648
      values[i] = seed % 17 === 0 ? NaN : seed / 2147483648
    }
    expect(discMaxFilter(values, w, h, cellM, radiusM)).toEqual(bruteForce(values, w, h, cellM, radiusM))
  })
})
