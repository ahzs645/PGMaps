/**
 * The taper port against CanWestAllometryCFS (Natural Resources Canada, Apache License 2.0;
 * https://github.com/dfelixsattler/CanWestAllometryCFS), read on 20 December 2026. Its KBEC table
 * (`data-raw/taper_coefs_kbec.R`) is the same 74 equations over 16 species × 13 BEC zones, transcribed
 * from FAIBBase as `kbec.json` is: all 208 species–zone rows equal to the last digit
 * (`docs/research/other-forest-models.md`). Its own regression test pins FAIBBase's whole-stem volume of
 * one western hemlock; this port gives the same tree. Nothing here ports CanWest's code.
 */
import { describe, expect, it } from 'vitest'
import kbec from './kbec.json'
import { treeVolume } from './treeVolume'

describe('taper port against CanWestAllometryCFS', () => {
  it('gives the FAIBBase whole-stem volume CanWest pins for a 30.7 cm, 27.4 m CWH hemlock (0.85515978 m³)', () => {
    const v = treeVolume({ species: 'H', bec: 'CWH', dbhCm: 30.7, heightM: 27.4 })!
    // CanWest's `test-volume.R` allows 1e-4 m³ against the same FAIBBase figure.
    expect(Math.abs(v.wholeStemM3 - 0.85515978)).toBeLessThan(1e-4)
  })

  it('carries the coefficients of CanWest’s first KBEC equation (AC in the AT zone) and its table shape', () => {
    expect(kbec.coefficients.AC.AT).toEqual([
      0.697074, 0.984191, 0.092048, 0.571823, -0.532732, 0.585361, 1.0315, 0.018622, -0.225146, 1.004456,
    ])
    expect(kbec.species).toHaveLength(16)
    expect(kbec.bec).toHaveLength(13)
  })
})
