import { describe, expect, it } from 'vitest'
import { sharpPixelRatio } from './MapSharpness'

describe('sharpPixelRatio', () => {
  it('draws a plain screen twice as fine and leaves a dense one alone', () => {
    expect(sharpPixelRatio(1)).toBe(2)
    expect(sharpPixelRatio(1.5)).toBe(2)
    expect(sharpPixelRatio(2)).toBe(2)
    expect(sharpPixelRatio(3)).toBe(3)
  })
})
