import { describe, expect, it } from 'vitest'
import type { CampusMark, MarkKind } from '../campusMarks'
import {
  editorLayers,
  insideLayers,
  layerNeeded,
  layersChanged,
  layerShown,
  marksShown,
  outdoorLayers,
  plainLayers,
  readLayers,
  switchLayer,
  type EditorLayer,
} from './layers'
import { editorSteps, type EditorStep } from './steps'

const all = [...outdoorLayers, ...insideLayers]
const shown = (step: EditorStep, choices = plainLayers) => all.filter((layer) => layerShown(choices, step, layer))

describe('editor layers', () => {
  it('has every layer in one of the two lists', () => {
    expect([...all].sort()).toEqual(Object.keys(editorLayers).sort())
  })
  it('opens every step with whole buildings and what can be edited on them', () => {
    const usual: EditorLayer[] = ['buildings', 'marks', 'reserved', 'signs', 'fences', 'doors', 'areas', 'labels']
    for (const step of editorSteps) {
      expect(shown(step)).toEqual(expect.arrayContaining(usual))
      for (const layer of ['floors', 'trees', 'indoor'] as const) expect(shown(step)).not.toContain(layer)
    }
    expect(editorSteps.filter((step) => shown(step).includes('paths'))).toEqual(['paths', 'doors', 'access', 'walk'])
  })
  it('lets the buildings be switched off and a floor on in every step, and remembers it', () => {
    const off = switchLayer(switchLayer(plainLayers, 'buildings', false), 'floors', true)
    for (const step of editorSteps) {
      expect(layerNeeded(step, 'buildings') || layerNeeded(step, 'floors')).toBe(false)
      expect(shown(step, readLayers(JSON.stringify(off)))).toContain('floors')
      expect(shown(step, readLayers(JSON.stringify(off)))).not.toContain('buildings')
    }
  })
  it('keeps what a step works on, whatever is switched off', () => {
    const off = all.reduce((choices, layer) => switchLayer(choices, layer, false), plainLayers)
    expect(shown('paths', off)).toEqual(['paths'])
    expect(shown('doors', off)).toEqual(['paths', 'doors'])
    expect(shown('places', off)).toEqual(['marks', 'reserved', 'signs'])
    expect(shown('access', off)).toEqual(['fences', 'doors', 'areas'])
    expect(shown('walk', off)).toEqual([])
  })
  it('reads back what it kept and drops what it cannot use', () => {
    const choices = { ...switchLayer(plainLayers, 'marks', true), floor: 0.5, base: 'satellite' as const }
    expect(readLayers(JSON.stringify(choices))).toEqual(choices)
    expect(layersChanged(choices)).toBe(true)
    expect(readLayers('{"shown":{"marks":"yes","other":true},"floor":0,"outside":9,"base":"x"}')).toEqual(plainLayers)
    for (const bad of [null, '', '{', 'null', '3', '[]']) expect(readLayers(bad)).toEqual(plainLayers)
  })
})

describe('the symbols on the editor’s map', () => {
  const kinds: MarkKind[] = ['pay-station', 'accessible-parking', 'assembly-point', 'sign', 'hydrant']
  const marks = kinds.map((kind): CampusMark => ({ id: kind, kind, name: kind, floor: 'outdoors', at: [0, 0] }))
  const ids = (...rest: [{ marks: boolean; reserved: boolean }, string?]) => marksShown(marks, ...rest).map((m) => m.id)
  it('has the reserved parking and safety points that visitors ask for, and leaves the 3D signs to the model', () => {
    expect(ids({ marks: true, reserved: true })).toEqual(['pay-station', 'accessible-parking', 'assembly-point'])
  })
  it('switches the two apart, and keeps the chosen one', () => {
    expect(ids({ marks: true, reserved: false })).toEqual(['pay-station'])
    expect(ids({ marks: false, reserved: true })).toEqual(['accessible-parking', 'assembly-point'])
    expect(ids({ marks: false, reserved: false }, 'sign')).toEqual(['sign'])
  })
})
