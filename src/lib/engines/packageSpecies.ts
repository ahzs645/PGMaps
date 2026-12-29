/**
 * The species a scene package names (`ScenePackage.trees.species`, `ScenePackage.species`): each id, and the four
 * numbers the package gives an engine to build a matching model by (its name, crown width over height, crown base over
 * height, and whether it is a broadleaf). The wire format's own table, so the host needs no page to write a package.
 *
 * The values are the road view's drawings' (`SPECIES_CROWN_RATIO`, `isBroadleaf` and `TREE_SPECIES_IDS` in
 * `src/pages/dev-forestry/forest.ts`; each drawing's label and crown base in `impostor.ts`), in `TREE_SPECIES_IDS`'s
 * order, and `packageSpecies.test.ts` beside those files holds them equal value for value: a species added there is
 * added here, on the end, in the same change. DOM-free and network-free.
 */

export type PackageSpeciesId =
  | 'pine'
  | 'spruce'
  | 'fir'
  | 'douglasFir'
  | 'aspen'
  | 'birch'
  | 'hemlock'
  | 'blackSpruce'
  | 'cottonwood'
  | 'westernRedcedar'
  | 'westernLarch'
  | 'ponderosaPine'
  | 'sitkaSpruce'
  | 'yellowCedar'
  | 'redAlder'
  | 'bigleafMaple'
  | 'garryOak'

/** How a species is drawn, as the package tells an engine (`ScenePackage.species`). */
export type PackageSpeciesInfo = { label: string; crownRatio: number; crownBase: number; broadleaf: boolean }

/** Every package species, in the order they were added (the road view's `TREE_SPECIES_IDS`). */
export const PACKAGE_SPECIES: Readonly<Record<PackageSpeciesId, Readonly<PackageSpeciesInfo>>> = {
  pine: { label: 'Lodgepole pine', crownRatio: 0.14, crownBase: 0.54, broadleaf: false },
  spruce: { label: 'Interior spruce', crownRatio: 0.17, crownBase: 0.3, broadleaf: false },
  fir: { label: 'Subalpine fir', crownRatio: 0.12, crownBase: 0.25, broadleaf: false },
  douglasFir: { label: 'Interior Douglas-fir', crownRatio: 0.2, crownBase: 0.36, broadleaf: false },
  aspen: { label: 'Trembling aspen', crownRatio: 0.22, crownBase: 0.44, broadleaf: true },
  birch: { label: 'Paper birch', crownRatio: 0.2, crownBase: 0.48, broadleaf: true },
  hemlock: { label: 'Western hemlock', crownRatio: 0.19, crownBase: 0.28, broadleaf: false },
  blackSpruce: { label: 'Black spruce', crownRatio: 0.09, crownBase: 0.3, broadleaf: false },
  cottonwood: { label: 'Black cottonwood', crownRatio: 0.24, crownBase: 0.42, broadleaf: true },
  westernRedcedar: { label: 'Western redcedar', crownRatio: 0.21, crownBase: 0.2, broadleaf: false },
  westernLarch: { label: 'Western larch', crownRatio: 0.14, crownBase: 0.48, broadleaf: false },
  ponderosaPine: { label: 'Ponderosa pine', crownRatio: 0.18, crownBase: 0.46, broadleaf: false },
  sitkaSpruce: { label: 'Sitka spruce', crownRatio: 0.21, crownBase: 0.26, broadleaf: false },
  yellowCedar: { label: 'Yellow-cedar', crownRatio: 0.15, crownBase: 0.22, broadleaf: false },
  redAlder: { label: 'Red alder', crownRatio: 0.22, crownBase: 0.36, broadleaf: true },
  bigleafMaple: { label: 'Bigleaf maple', crownRatio: 0.27, crownBase: 0.32, broadleaf: true },
  garryOak: { label: 'Garry oak', crownRatio: 0.26, crownBase: 0.3, broadleaf: true },
}

/** A package's `species` record for the species it lists, each a fresh object. */
export function packageSpeciesRecord(ids: readonly PackageSpeciesId[]): Record<string, PackageSpeciesInfo> {
  return Object.fromEntries(ids.map((id) => [id, { ...PACKAGE_SPECIES[id] }]))
}
