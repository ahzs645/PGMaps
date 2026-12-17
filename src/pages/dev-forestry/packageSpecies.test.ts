import { describe, expect, expectTypeOf, it } from 'vitest'
import { PACKAGE_SPECIES, type PackageSpeciesId as WirePackageSpeciesId } from '@/lib/engines/packageSpecies'
import {
  isBroadleaf,
  PACKAGE_SPECIES_IDS,
  SPECIES_CROWN_RATIO,
  TREE_SPECIES_IDS,
  type PackageSpeciesId,
} from './forest'
import { TREE_SPECIES_DRAWING } from './impostor'

// The engine host's package-species table (`src/lib/engines/packageSpecies.ts`) is the wire format's copy of the road
// view's drawings: a species added to `TREE_SPECIES_IDS` is added there, on the end, in the same change.
describe('the package species the engine host names', () => {
  it('are the road view’s species, in the same order', () => {
    expect(Object.keys(PACKAGE_SPECIES)).toEqual(TREE_SPECIES_IDS)
    expect(Object.keys(PACKAGE_SPECIES)).toEqual(PACKAGE_SPECIES_IDS)
    expectTypeOf<WirePackageSpeciesId>().toEqualTypeOf<PackageSpeciesId>()
  })

  it('carry each drawing’s label, crown ratio, crown base and leaf, value for value', () => {
    for (const id of TREE_SPECIES_IDS) {
      const drawing = TREE_SPECIES_DRAWING[id]
      expect(PACKAGE_SPECIES[id]).toEqual({
        label: drawing.label,
        crownRatio: SPECIES_CROWN_RATIO[id],
        crownBase: drawing.crownBase,
        broadleaf: isBroadleaf(id),
      })
      expect(PACKAGE_SPECIES[id].broadleaf).toBe(Boolean(drawing.broadleaf))
    }
  })
})
