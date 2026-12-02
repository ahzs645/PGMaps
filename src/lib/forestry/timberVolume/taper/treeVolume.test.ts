/**
 * The port against FAIBBase itself: 192 trees (8 BEC zones × 8 species groups × 3 sizes, some heights
 * off the 10 cm grid) run through FAIBBase's own `treeVolCalculator` in R 4.3
 * (`scripts/timber-volume-validation/faibbase_reference.R`).
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { taperSpecies, treeVolume, treeVolumeProblem } from './treeVolume'

const rows = readFileSync(new URL('../fixtures/faibbase-tree-volumes.csv', import.meta.url), 'utf8')
  .trim()
  .split('\n')
const head = rows[0].split(',')
const trees = rows.slice(1).map((line) => Object.fromEntries(line.split(',').map((v, i) => [head[i], v])))

describe('BC taper volume (Kozak 2002 BEC), against FAIBBase', () => {
  it('matches FAIBBase’s whole-stem, merchantable and stump volume for every reference tree', () => {
    expect(trees).toHaveLength(192)
    let worst = 0
    for (const t of trees) {
      const v = treeVolume({ species: t.SP0, bec: t.BEC, dbhCm: Number(t.DBH), heightM: Number(t.HT) })!
      for (const [mine, theirs] of [
        [v.wholeStemM3, Number(t.VOL_WSV)],
        [v.merchantableM3, Number(t.VOL_BELOW_UTOP)],
        [v.aboveTopM3, Number(t.VOL_ABOVE_UTOP)],
        [v.stumpM3, Number(t.VOL_STUMP)],
      ])
        worst = Math.max(worst, Math.abs(mine - theirs))
      if (t.HT_UTOP !== 'NA' && t.HT_UTOP !== '') expect(v.topHeightM).toBeCloseTo(Number(t.HT_UTOP), 6)
    }
    expect(worst).toBeLessThan(1e-9)
  })

  it('maps BC species codes to FAIBBase’s groups and says why a tree has no volume', () => {
    expect(['PLI', 'SX', 'FDI', 'CW', 'ACT', 'AT', 'EP', 'YC', 'BL', 'HW'].map(taperSpecies)).toEqual([
      'PL',
      'S',
      'F',
      'C',
      'AC',
      'AT',
      'E',
      'Y',
      'B',
      'H',
    ])
    expect(taperSpecies('ZZ')).toBeNull()
    expect(treeVolumeProblem({ species: 'PL', bec: 'SBS', dbhCm: 30, heightM: 1 })).toMatch(/height/)
    expect(treeVolumeProblem({ species: 'PL', bec: 'XXX', dbhCm: 30, heightM: 20 })).toMatch(/BEC zone/)
    expect(treeVolume({ species: 'PL', bec: 'SBS', dbhCm: 30, heightM: 0 })).toBeNull()
  })
})
