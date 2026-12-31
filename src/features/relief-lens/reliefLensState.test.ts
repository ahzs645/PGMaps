import { describe, expect, it } from 'vitest'
import { RELIEF_PRESETS, RELIEF_VIEWS, reliefViewInfo } from '@pgmaps/geo-toolkit/terrain/relief'
import {
  applyPreset,
  changeLook,
  changeSettings,
  decodeReliefLens,
  DEFAULT_RELIEF_LENS,
  encodeReliefLens,
  flipLight,
  lookInUse,
  presetInUse,
  resetView,
  takeGround,
  takeRange,
  type ReliefLensState,
} from './reliefLensState'

describe('relief lens state', () => {
  it('opens on the combined view, which is a preset', () => {
    expect(presetInUse(DEFAULT_RELIEF_LENS)?.id).toBe('combined')
    expect(encodeReliefLens(DEFAULT_RELIEF_LENS)).toBeNull()
  })

  it('names the preset in use until something it set is changed', () => {
    for (const preset of RELIEF_PRESETS) {
      const state = applyPreset(DEFAULT_RELIEF_LENS, preset)
      expect(presetInUse(state)?.id).toBe(preset.id)
      expect(presetInUse(changeLook(state, { contrast: 2 }))).toBeNull()
    }
    const low = applyPreset(DEFAULT_RELIEF_LENS, RELIEF_PRESETS.find((p) => p.id === 'low-sun')!)
    expect(presetInUse(flipLight(low))).toBeNull()
    expect(flipLight(flipLight(low))).toEqual(low)
  })

  it('remembers each view’s look, and forgets one on reset', () => {
    let state = changeSettings(DEFAULT_RELIEF_LENS, { view: 'slope' })
    state = changeLook(state, { ramp: 'magma', contrast: 2 })
    state = changeSettings(state, { view: 'sky-view' })
    expect(lookInUse(state).ramp).toEqual(reliefViewInfo('sky-view').ramp)
    state = changeSettings(state, { view: 'slope' })
    expect(lookInUse(state).ramp).not.toEqual(reliefViewInfo('slope').ramp)
    // Contrast 0.85 × 2 about the middle of 0–35.
    expect(lookInUse(state).range[1] - lookInUse(state).range[0]).toBeCloseTo(35 / 1.7, 6)
    expect(lookInUse(resetView(state)).ramp).toEqual(reliefViewInfo('slope').ramp)
  })

  it('keeps a measured range through a small change of ground', () => {
    const state = takeRange(DEFAULT_RELIEF_LENS, 'slope', [0, 20])
    expect(takeRange(state, 'slope', [0.5, 21])).toBe(state)
    expect(takeRange(state, 'slope', [0, 40]).ranges.slope).toEqual([0, 40])
  })

  it('goes through a link and back for every view', () => {
    for (const { id, settings } of RELIEF_VIEWS) {
      const state: ReliefLensState = {
        ...changeSettings(DEFAULT_RELIEF_LENS, { view: id, ...(settings.includes('radius') ? { radius: 25 } : {}) }),
        looks: { [id]: { contrast: 1.4, ramp: 'viridis', reverse: true } },
        ranges: { [id]: [-0.25, 0.25] },
        autoContrast: false,
        waterLevel: 575.5,
        mode: 'map',
        place: { x: 0.25, y: 0.5, diameter: 320 },
        opacity: 0.7,
      }
      const text = encodeReliefLens(state)!
      expect(decodeURIComponent(new URLSearchParams({ relief: text }).toString())).toBe(`relief=${text}`)
      expect(decodeReliefLens(text)).toEqual(state)
    }
  })

  it('opens as usual on a link it cannot read', () => {
    for (const text of ['', 'nonsense', 'v:nothing', 'v:slope;ve:abc'])
      expect(decodeReliefLens(text)).toBe(DEFAULT_RELIEF_LENS)
    const odd = decodeReliefLens('v:slope;k:900;rp:none;l:1,x,3;o:7')
    expect(odd).toMatchObject({ looks: { slope: {} }, place: null, opacity: 1, autoContrast: true })
  })

  it('keeps red-cyan in the link and its screen height steady', () => {
    const on = { ...DEFAULT_RELIEF_LENS, redCyan: { strength: 3, invert: true } }
    expect(decodeReliefLens(encodeReliefLens(on)).redCyan).toEqual({ strength: 3, invert: true })
    expect(lookInUse(on).anaglyph).toBeUndefined()
    const first = takeGround(on, [600, 640])
    expect(lookInUse(first).anaglyph).toEqual({ strength: 3, invert: true, referenceElevation: 620 })
    expect(takeGround(first, [604, 642])).toBe(first)
    expect(takeGround(first, [640, 700]).screenHeight).toBe(670)
  })
})
