import { describe, expect, it } from 'vitest'
import { creditsFitBeside, LEAST_CREDITS_WIDTH } from './map-credits-row'

describe('creditsFitBeside', () => {
  const folded = 26
  it('puts the folded button beside a legend, with a gap on both sides', () => {
    expect(creditsFitBeside({ credits: folded, legendLeft: 42, leftEdge: 0 })).toBe(true)
    expect(creditsFitBeside({ credits: folded, legendLeft: 41, leftEdge: 0 })).toBe(false)
  })
  it('leaves room for a scale bar', () => {
    expect(creditsFitBeside({ credits: folded, legendLeft: 200, leftEdge: 110 })).toBe(true)
    expect(creditsFitBeside({ credits: folded, legendLeft: 140, leftEdge: 110 })).toBe(false)
  })
  it('lets long credits wrap, but not into a column', () => {
    const room = LEAST_CREDITS_WIDTH + 16
    expect(creditsFitBeside({ credits: 900, legendLeft: room, leftEdge: 0 })).toBe(true)
    expect(creditsFitBeside({ credits: 900, legendLeft: room - 1, leftEdge: 0 })).toBe(false)
  })
  it('has nothing to place where a map draws no credits', () => {
    expect(creditsFitBeside({ credits: 0, legendLeft: 500, leftEdge: 0 })).toBe(false)
  })
})
