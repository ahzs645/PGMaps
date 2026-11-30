import { describe, expect, it } from 'vitest'
import { CASE_COLOURS, CASE_FALLBACK, CASE_TOKENS, tokenColour } from './colors'

describe('case colours', () => {
  it('read a status token as MapLibre reads a colour', () => {
    expect(tokenColour(' 26 90.5% 37.1%')).toBe('hsl(26, 90.5%, 37.1%)')
    expect(tokenColour('0 0% 3.9%')).toBe('hsl(0, 0%, 3.9%)')
    expect(tokenColour('')).toBeNull()
    expect(tokenColour('#b5651d')).toBeNull()
  })

  it('draw every standing from a token, with a fallback for each', () => {
    for (const k of Object.keys(CASE_TOKENS) as (keyof typeof CASE_TOKENS)[]) {
      expect(CASE_COLOURS[k]).toBe(`hsl(var(${CASE_TOKENS[k]}))`)
      expect(CASE_FALLBACK[k]).toMatch(/^hsl\(/)
    }
  })
})
