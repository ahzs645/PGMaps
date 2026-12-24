import { describe, expect, it } from 'vitest'

import { tiedWith, type Contender } from './settled'

const view = (value: number, bearing: number, x = 0): Contender => ({ value, bearing, place: [x, 0] })

describe('whether a search settled', () => {
  it('is settled when the best stands clear', () => {
    expect(tiedWith([view(1, 0), view(0.6, 90)], 0.1)).toEqual([])
    expect(tiedWith([view(1, 0)], 0.1)).toEqual([])
    expect(tiedWith([], 0.1)).toEqual([])
  })

  it('is not when another direction or place fits about as well', () => {
    expect(tiedWith([view(1, 0), view(0.95, 90)], 0.1)).toEqual([1])
    expect(tiedWith([view(0.95, 2, 20), view(1, 0)], 0.1)).toEqual([0])
  })

  it('does not count the same view twice, across north too', () => {
    expect(tiedWith([view(1, 358), view(0.99, 3, 2)], 0.1)).toEqual([])
  })

  it('keeps its sense when every score is below zero', () => {
    expect(tiedWith([view(-1, 0), view(-1.05, 90)], 0.1)).toEqual([1])
    expect(tiedWith([view(-1, 0), view(-1.5, 90)], 0.1)).toEqual([])
  })
})
