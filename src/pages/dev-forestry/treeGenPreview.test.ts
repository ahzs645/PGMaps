import { describe, expect, it } from 'vitest'
import { baseline } from '@/lib/forestry/forestSimulation'
import { BURNT_TINT } from './burntStands'
import type { TreeInstance } from './forest'
import { previewStems } from './treeGenPreview'

const tree: TreeInstance = {
  lng: -121.9,
  lat: 53.91,
  elevationMeters: 800,
  heightMeters: 20,
  slenderness: 0.2,
  tone: 0.5,
  species: 'spruce',
  variant: 1,
}

describe('the TreeGen preview’s stems', () => {
  it('names each stem’s regional model and keeps its species, place and size', () => {
    const stems = previewStems(
      [tree, { ...tree, inventoryModel: 'engelmannSpruce' }, { ...tree, species: 'cottonwood' }],
      baseline,
    )
    expect(stems.map((stem) => stem.drawing)).toEqual(['spruce', 'engelmannSpruce', 'aspen'])
    expect(stems.map((stem) => stem.species)).toEqual(['spruce', 'spruce', 'cottonwood'])
    for (const stem of stems)
      expect(stem).toMatchObject({ lng: -121.9, lat: 53.91, heightMeters: 20, slenderness: 0.2 })
  })

  it('stands a burnt tree dead, and leaves colours made for the usual drawings behind', () => {
    const [burnt, bright] = previewStems(
      [
        { ...tree, state: 'dead', tint: BURNT_TINT },
        { ...tree, lift: 1.68 },
      ],
      baseline,
    )
    expect(burnt).toMatchObject({ drawing: 'snag', slenderness: 0.088, heightMeters: 20, tint: undefined })
    expect(bright).toMatchObject({ drawing: 'spruce', lift: undefined })
  })

  it('kills every stem at certain mortality', () => {
    expect(previewStems([tree], { mortalityPercent: 100, years: 1 })[0].drawing).toBe('snag')
  })
})
