import { describe, expect, it } from 'vitest'
import { growing, NO_STAND, standOf } from './stands'

const stand = (more: Record<string, unknown>) =>
  standOf({
    BCLCS_LEVEL_2: 'T',
    SPECIES_CD_1: 'SX',
    PROJ_AGE_1: 120,
    LIVE_STAND_VOLUME_175: 300,
    DEAD_STAND_VOLUME_175: 20,
    SITE_INDEX: 18,
    ...more,
  })

describe('what grows on open ground', () => {
  it('adds each stand’s hectares times its own volume, and leads with the species on most ground', () => {
    const stands = [
      stand({}),
      stand({ SPECIES_CD_1: 'PLI', LIVE_STAND_VOLUME_175: 100, SITE_INDEX: 12 }),
      stand({ SPECIES_CD_1: 'SW' }),
    ]
    const g = growing(stands, new Map([[1, 10], [2, 20], [3, 15]])) // prettier-ignore
    expect(g.volume).toBeCloseTo(10 * 320 + 20 * 120 + 15 * 320)
    expect(g.volumeHa).toBe(45)
    expect(g.missingHa).toBe(0)
    expect(g.species).toEqual([
      { name: 'spruce', hectares: 25 },
      { name: 'lodgepole pine', hectares: 20 },
    ])
    expect(g.siteIndex).toBeCloseTo((25 * 18 + 20 * 12) / 45)
  })

  it('never counts ground without a value as empty, and does not call ground without trees missing', () => {
    const stands = [
      stand({ LIVE_STAND_VOLUME_175: null }),
      stand({ BCLCS_LEVEL_2: 'N', SPECIES_CD_1: null, LIVE_STAND_VOLUME_175: null }),
      stand({ PROJ_AGE_1: 30 }),
    ]
    const g = growing(stands, new Map([[NO_STAND, 5], [1, 7], [2, 3], [3, 4]])) // prettier-ignore
    expect(g.volume).toBeNull()
    expect(g.missingHa).toBeCloseTo(12)
  })
})
