import { expect, it } from 'vitest'
import { median } from './median'

it('takes the middle by value, not by text, and leaves the list alone', () => {
  const values = [10, 9, 100]
  expect(median(values)).toBe(10)
  expect(values).toEqual([10, 9, 100])
  expect(median([4, 1, 3, 2])).toBe(2.5)
  expect(median([7])).toBe(7)
})

it('has none for an empty list', () => expect(median([])).toBeNull())
