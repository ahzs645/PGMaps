import { describe, expect, it } from 'vitest'
import { firmness, shareAmongFirst } from './testRuns'

const run = (...links: number[]) => links.map((link) => ({ link }))

describe('test runs', () => {
  it('count how often a link is among the first', () => {
    expect(shareAmongFirst([run(2, 0, 1), run(2, 1, 0)], 4, 2)).toEqual([0.5, 0.5, 1, 0])
  })
  it('are put into words', () => {
    expect([1, 0.8, 0.79, 0.5, 0.49, 0].map(firmness)).toEqual([
      'firm',
      'firm',
      'likely',
      'likely',
      'depends',
      'depends',
    ])
  })
})
