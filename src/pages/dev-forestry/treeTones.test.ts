import { describe, expect, it } from 'vitest'

import { TREE_SPECIES_IDS, type TreeInstance } from './forest'
import { MOST_LIFT, SPECIES_LIFT, withMeasuredTones } from './treeTones'

const tree = (change: Partial<TreeInstance>): TreeInstance => ({
  lng: -122.7,
  lat: 53.9,
  elevationMeters: 600,
  heightMeters: 22,
  slenderness: 0.2,
  tone: 1,
  species: 'spruce',
  variant: 0,
  ...change,
})

describe('species brightness', () => {
  it('changes how bright a stem is drawn and nothing else', () => {
    const [drawn] = withMeasuredTones([tree({})])
    expect(drawn).toEqual({ ...tree({}), lift: SPECIES_LIFT.spruce })
  })

  it('leaves aspen, birch, shrubs and any stem with a colour of its own', () => {
    const own = [
      tree({ species: 'aspen' }),
      tree({ species: 'birch' }),
      tree({ form: 'shrub' }),
      tree({ tint: [0.4, 0.4, 0.3] }),
    ]
    withMeasuredTones(own).forEach((drawn, index) => expect(drawn).toBe(own[index]))
  })

  it('never dims a species, and never reaches the colours a treatment is written in', () => {
    for (const species of TREE_SPECIES_IDS) {
      expect(SPECIES_LIFT[species]).toBeGreaterThanOrEqual(1)
      expect(SPECIES_LIFT[species]).toBeLessThanOrEqual(MOST_LIFT)
    }
    // The warmest tint a stem can take (`tintOf`): 2 and over is a treatment colour.
    expect(MOST_LIFT * 1.12).toBeLessThan(2)
  })
})
