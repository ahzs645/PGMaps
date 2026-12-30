import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import pins from './logo-pins.json'
import { isOval, pinSize, pinWithin } from './logoPins'
import { svgBox } from './logoSizes'
import { logoNames, logoUrl } from './placeLogos'

describe('the pin of an oval logo', () => {
  it('has the shape of the logo’s own picture', () => {
    for (const [name, { width, height }] of Object.entries(pins)) {
      expect(logoNames).toContain(name)
      const file = decodeURIComponent(logoUrl(name, 'map')!.split('?')[0].split('/').pop()!)
      const [, , w, h] = svgBox(readFileSync(new URL('./logos/' + file, import.meta.url), 'utf8'))!
      expect(w / h, name).toBeCloseTo(width / height, 1)
      // One that is about round needs no entry.
      expect(Math.abs(1 - width / height), name).toBeGreaterThan(0.1)
    }
  })

  it('takes as much of the map as a round one, and fits the same square in a list', () => {
    const logo = 'david-douglas-garden'
    const { width, height } = pinSize(logo, 36)
    expect(height).toBeGreaterThan(width)
    expect(Math.abs(width * height - 36 * 36)).toBeLessThan(40)
    expect(width).toBeGreaterThanOrEqual(24)
    expect(pinWithin(logo, 32).height).toBe(32)
    expect(pinWithin(logo, 32).width).toBeCloseTo(22.2, 1)
  })

  it('stays round for any other', () => {
    expect([isOval('khasdzoon-yuskut'), isOval(undefined)]).toEqual([false, false])
    expect(pinSize('khasdzoon-yuskut', 36)).toEqual({ width: 36, height: 36 })
    expect(pinWithin(undefined, 32)).toEqual({ width: 32, height: 32 })
  })
})
