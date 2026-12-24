import { describe, expect, it } from 'vitest'
import { layersChanged, layerShown, plainLayers, readLayers, switchLayer } from './layers'

describe('editor layers', () => {
  it('leaves each step as it was until something is switched', () => {
    const shown = (step: 'paths' | 'offices' | 'walk') =>
      (['labels', 'indoor', 'paths', 'doors', 'marks', 'areas'] as const).filter((l) =>
        layerShown(plainLayers, step, l),
      )
    expect(shown('paths')).toEqual(['labels', 'paths', 'doors', 'areas'])
    expect(shown('offices')).toEqual(['labels', 'doors', 'areas'])
    expect(shown('walk')).toEqual(['labels', 'paths', 'doors', 'marks', 'areas'])
  })
  it('keeps what a step works on, whatever is switched off', () => {
    const off = switchLayer(switchLayer(plainLayers, 'paths', false), 'doors', false)
    expect(layerShown(off, 'paths', 'paths')).toBe(true)
    expect(layerShown(off, 'paths', 'doors')).toBe(false)
    expect(layerShown(off, 'doors', 'doors')).toBe(true)
    expect(layerShown(off, 'walk', 'paths')).toBe(false)
  })
  it('reads back what it kept and drops what it cannot use', () => {
    const choices = { ...switchLayer(plainLayers, 'marks', true), floor: 0.5, base: 'satellite' as const }
    expect(readLayers(JSON.stringify(choices))).toEqual(choices)
    expect(layersChanged(choices)).toBe(true)
    expect(readLayers('{"shown":{"marks":"yes","other":true},"floor":0,"outside":9,"base":"x"}')).toEqual(plainLayers)
    for (const bad of [null, '', '{', 'null', '3', '[]']) expect(readLayers(bad)).toEqual(plainLayers)
  })
})
