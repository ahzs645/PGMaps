/**
 * How bright each species is drawn against the others (View options, Trees, *Species brightness*). DOM-free and
 * network-free.
 *
 * Measured, not chosen (`scripts/forestry/tree-tone/`): in summer Sentinel-2 images a closed BC conifer stand is 70 to
 * 85% as bright as aspen and birch, where the road view's own drawing makes most conifers 25 to 45%. Only the ratio
 * between species is taken from the images. How bright the whole forest is drawn stays the road view's own, held by
 * aspen and birch, whose lift is 1.
 *
 * A colour only: every tree covers the pixels it did, so screening and every number are unchanged.
 */
import type { TreeInstance, TreeSpeciesId } from './forest'

/** The most a stem's tint can carry: past it, it would read as a treatment colour (`treeLayer.ts`). */
export const MOST_LIFT = 1.75

/**
 * What a species' foliage colour (sRGB) is multiplied by to stand against aspen and birch as it does from space. Found by
 * drawing, measuring and correcting twice; fir, Douglas-fir and black spruce stop at `MOST_LIFT`, a little short.
 */
export const SPECIES_LIFT: Record<TreeSpeciesId, number> = {
  aspen: 1,
  birch: 1,
  cottonwood: 1.11,
  redAlder: 1.22,
  bigleafMaple: 1.17,
  pine: 1.43,
  spruce: 1.68,
  fir: 1.75,
  douglasFir: 1.75,
  hemlock: 1.7,
  blackSpruce: 1.75,
  westernRedcedar: 1.35,
  westernLarch: 1.05,
  // Too few pure closed stands to measure, so their nearest measured kin's brightness against their own drawing's.
  sitkaSpruce: 1.58,
  yellowCedar: 1.2,
  ponderosaPine: 1.35,
  garryOak: 1.4,
}

/** A patch as it is drawn: the same stems, each at its species' measured brightness. */
export function withMeasuredTones(trees: TreeInstance[]): TreeInstance[] {
  return trees.map((tree) => {
    const lift = SPECIES_LIFT[tree.species]
    // A treatment or burnt colour stands in place of the species' own.
    return lift === 1 || tree.tint || tree.form === 'shrub' ? tree : { ...tree, lift }
  })
}
