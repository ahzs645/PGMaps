import { describe, expect, it } from 'vitest'
import { baseline } from '@/lib/forestry/forestSimulation'
import { BURNT_TINT } from './burntStands'
import { treeDrawing, type TreeInstance } from './forest'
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
    const { trees: stems } = previewStems(
      [tree, { ...tree, inventoryModel: 'engelmannSpruce' }, { ...tree, species: 'cottonwood' }],
      baseline,
    )
    expect(stems.map((stem) => stem.drawing)).toEqual(['spruce', 'engelmannSpruce', 'aspen'])
    expect(stems.map((stem) => stem.species)).toEqual(['spruce', 'spruce', 'cottonwood'])
    for (const stem of stems)
      expect(stem).toMatchObject({ lng: -121.9, lat: 53.91, heightMeters: 20, slenderness: 0.2 })
  })

  it('stands a burnt tree dead, and leaves colours made for the usual drawings behind', () => {
    const {
      trees: [burnt, bright],
    } = previewStems(
      [
        { ...tree, state: 'dead', tint: BURNT_TINT },
        { ...tree, lift: 1.68 },
      ],
      baseline,
    )
    expect(burnt).toMatchObject({ drawing: 'snag', slenderness: 0.088, heightMeters: 20, tint: undefined })
    expect(bright).toMatchObject({ drawing: 'spruce', lift: undefined })
  })

  const shrub: TreeInstance = { ...tree, species: 'aspen', form: 'shrub', heightMeters: 3, slenderness: 0.8 }

  it('keeps tall shrub cover in its native drawing when a real aspen takes the selected model', () => {
    const aspen: TreeInstance = { ...tree, species: 'aspen' }
    const stand = previewStems([shrub, aspen], { ...baseline, preset: 'westernLarch' })
    expect(stand.trees).toEqual([{ ...aspen, drawing: 'westernLarch' }])
    expect(stand.shrubs).toEqual([shrub])
    expect(treeDrawing(stand.shrubs[0].species, stand.shrubs[0].form)).toBe('shrub')
  })

  it('applies tree mortality only to trees and preserves the colour of burnt brush', () => {
    const burnt = { ...shrub, state: 'dead' as const, tint: BURNT_TINT }
    const stand = previewStems([tree, shrub, burnt], { mortalityPercent: 100, years: 1, sentinel: true })
    expect(stand.trees.map((stem) => stem.drawing)).toEqual(['snag'])
    expect(stand.shrubs).toEqual([shrub, burnt])
  })
})
