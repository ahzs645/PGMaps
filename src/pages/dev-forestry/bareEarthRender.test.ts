import { describe, expect, it } from 'vitest'
import {
  BARE_EARTH_DRIVE,
  bareEarthAbsentNote,
  bareEarthCaption,
  bareEarthKey,
  bareEarthLookOf,
  bareEarthRestore,
  drawsBareEarthLook,
  wantsBareEarthRender,
} from './bareEarthRender'
import { drawGroupOf, withStandIns } from './viaReport/draftPictures'

const reviewer = {
  forest: true,
  imagery: true,
  reportLook: false,
  showAnalysis: true,
  showEvqo: false,
  showLandform: true,
  haze: true,
}

describe('bare-earth renders', () => {
  it('are wanted only by a recipe that prints the four-panel sheets and asks for a render', () => {
    const parts = ['cover', 'four-panel-sheets']
    expect(wantsBareEarthRender({ parts, options: { bareEarth: 'render' } })).toBe(true)
    expect(wantsBareEarthRender({ parts, options: { bareEarth: 'analysis' } })).toBe(false)
    expect(wantsBareEarthRender({ parts })).toBe(false)
    expect(wantsBareEarthRender({ parts: ['cover'], options: { bareEarth: 'render' } })).toBe(false)
  })

  it('draw no timber, imagery, analysis colours, drapes or haze, and put back only what they changed', () => {
    expect(drawsBareEarthLook({ ...reviewer, ...BARE_EARTH_DRIVE })).toBe(true)
    expect(drawsBareEarthLook(reviewer)).toBe(false)
    const before = bareEarthLookOf(reviewer)
    expect(before).toEqual(reviewer)
    // Everything still as the render left it: each setting it changed goes back, the ones it did not are left alone.
    expect(bareEarthRestore(before, { ...reviewer, ...BARE_EARTH_DRIVE })).toEqual({
      forest: true,
      imagery: true,
      showAnalysis: true,
      showLandform: true,
      haze: true,
    })
    // Nothing changed, nothing to put back.
    expect(bareEarthRestore(before, reviewer)).toEqual({})
  })

  it('are kept by scene, view, save and figure style', () => {
    const base = { sceneKey: 's1', viewId: 'v1', savedAt: 1764583200000, styleId: 'bare-earth-landform-fill' }
    const key = bareEarthKey(base)
    expect(bareEarthKey({ ...base })).toBe(key)
    for (const change of [{ sceneKey: 's2' }, { viewId: 'v2' }, { savedAt: '' }, { styleId: 'other' }])
      expect(bareEarthKey({ ...base, ...change })).not.toBe(key)
  })

  it('say what they are and why a view has none', () => {
    expect(bareEarthCaption('VP 1', 'one frame', 'Bare earth')).toBe(
      'Bare earth: the road view from VP 1, framed as its analysis figure (one frame), drawn after harvest without trees in Bare earth.',
    )
    expect(bareEarthAbsentNote('VP 1', 'the road view was closed')).toBe(
      'VP 1: no bare-earth render: the road view was closed.',
    )
  })

  it('are stood in for in the draft only when the recipe takes them, each its own group', () => {
    const drawn = { view: 'VP 2', caption: 'drawn', dataUrl: 'data:image/png;base64,AAAA', width: 40, height: 30 }
    const input = {
      images: { bareEarth: { 'VP 2': drawn } },
      views: [
        { id: 'v1', name: 'VP 1', aspect: 2 },
        { id: 'v2', name: 'VP 2', aspect: 2 },
      ],
      blocks: [],
      sheetStyle: 'topo-landscape' as const,
      figurePageMaps: false,
      beforeBy: 'pgmaps' as const,
    }
    const taken = withStandIns({ ...input, bareEarth: true })
    expect(drawGroupOf(taken.bareEarth!['VP 1'].dataUrl)).toBe('bare-earth:v1')
    expect(taken.bareEarth!['VP 1'].width / taken.bareEarth!['VP 1'].height).toBeCloseTo(2, 2)
    expect(taken.bareEarth!['VP 2']).toBe(drawn)
    // Not taken: what was drawn stays, nothing is stood in.
    const notTaken = withStandIns({ ...input, images: {} })
    expect(notTaken.bareEarth).toBeUndefined()
  })
})
