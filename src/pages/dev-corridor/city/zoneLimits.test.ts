import { describe, expect, it } from 'vitest'
import { heightLimit } from './zoneLimits'

describe('heightLimit', () => {
  it('reads the principal building limit, not the accessory or secondary ones', () => {
    expect(heightLimit('RS4')).toEqual({ metres: 11, clause: '10.4.6(2)', varies: false })
    expect(heightLimit('C1')).toMatchObject({ metres: 55, clause: '11.1.5(3)' })
  })
  it('reads a zone with a suffix from its base zone', () => {
    expect(heightLimit('C1l')).toEqual(heightLimit('C1'))
  })
  it('says when the limit turns on the use, and has none for an unknown zone', () => {
    expect(heightLimit('C5')?.varies).toBe(true)
    expect(heightLimit('')).toBeNull()
    expect(heightLimit('XX')).toBeNull()
  })
})
