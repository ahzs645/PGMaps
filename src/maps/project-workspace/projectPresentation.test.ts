import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { scenesAddToLayers } from './projectPresentation'

function scenes(...layerSets: string[][]) {
  return {
    scenes: layerSets.map((visibleLayerIds, index) => ({
      label: `Scene ${index}`,
      title: '',
      text: '',
      focus: '',
      visibleLayerIds,
    })),
  }
}

function packageScenes(name: string) {
  return JSON.parse(readFileSync(`public/data/projects/${name}`, 'utf8')) as Parameters<typeof scenesAddToLayers>[0]
}

describe('scenesAddToLayers', () => {
  it('drops scenes that only switch one layer', () => {
    expect(scenesAddToLayers(scenes(['base', 'score', 'points'], ['base', 'score'], ['base', 'score']))).toBe(false)
    expect(scenesAddToLayers(packageScenes('scorebuilder/preset-pedestrian-network-study-mi.json'))).toBe(false)
    expect(scenesAddToLayers(packageScenes('heat-shade-priority.json'))).toBe(false)
  })

  it('drops a single scene and scenes that change nothing', () => {
    expect(scenesAddToLayers(scenes(['base']))).toBe(false)
    expect(scenesAddToLayers(scenes(['base', 'score'], ['base', 'score']))).toBe(false)
  })

  it('keeps scenes that move between layers', () => {
    expect(scenesAddToLayers(scenes(['base', 'heat'], ['base', 'rain']))).toBe(true)
    expect(scenesAddToLayers(packageScenes('echoscreen-climate-health.json'))).toBe(true)
  })
})
