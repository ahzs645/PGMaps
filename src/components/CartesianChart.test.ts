import { describe, expect, it } from 'vitest'
import { rowsThatFit } from './CartesianChart'

describe('rows of a ranked chart that fit its pane', () => {
  it('keeps every row when they all have room', () => {
    expect(rowsThatFit(10, 220, 18)).toBe(10)
    expect(rowsThatFit(2, 98, 18)).toBe(2)
  })
  it('keeps the leading rows that fit above the axis and the note', () => {
    expect(rowsThatFit(10, 180, 18)).toBe(6)
    expect(rowsThatFit(15, 100, 18)).toBe(2)
  })
  it('leaves the rows alone before the pane is measured, or where a note would leave no chart', () => {
    expect(rowsThatFit(10, 0, 18)).toBe(10)
    expect(rowsThatFit(10, 90, 18)).toBe(10)
  })
})
