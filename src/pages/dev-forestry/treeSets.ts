/**
 * The road view's trees as the shared tree record (`src/lib/trees/treeRecord.ts`): the stems it places, and a tree list
 * someone imported. Read over the arrays the page holds; nothing the page draws or counts goes through here.
 * DOM-free and network-free.
 */
import { treePlane, treeSet, type TreeSet } from '@/lib/trees/treeRecord'
import { packageSpecies, type TreeInstance } from './forest'
import type { ImportedTree } from './stand/treeListImport'

/**
 * Placed stems about `origin`. A stem of the inventory or the regional stand is the placing rule's in every part. One
 * from an imported list may have had a missing crown or species filled in for drawing, so its crown's basis is left
 * unknown: read the list itself (`listedTrees`) for what was measured.
 */
export function placedTrees(stems: readonly TreeInstance[], origin: TreeSet['origin']): TreeSet {
  const plane = treePlane(origin)
  return treeSet(stems.length, origin, (i, tree) => {
    const stem = stems[i]
    ;[tree.east, tree.north] = plane.offset(stem.lng, stem.lat)
    tree.foot = Number.isFinite(stem.elevationMeters) ? stem.elevationMeters : null
    tree.height = stem.heightMeters
    tree.crownWidth = stem.heightMeters * stem.slenderness
    tree.crownFrom = stem.source === 'imported' ? null : 'rule'
    tree.crownBase = stem.crownBase ?? null
    tree.dbhCm = stem.dbhCm ?? null
    const shrub = stem.form === 'shrub'
    // The shrub drawing stands for no species: the stem's own is only what an older engine draws in its place.
    tree.species = shrub ? null : packageSpecies(stem.species)
    tree.growth = shrub ? 'shrub' : 'tree'
    if (stem.state) {
      tree.state = stem.state
      tree.stateFrom = 'rule'
    }
    tree.found = stem.source === 'imported' ? 'listed' : (stem.source ?? null)
  })
}

/** An imported tree list about `origin`: only what the file gives. `surveyed` when the person knows it. */
export function listedTrees(
  trees: readonly ImportedTree[],
  origin: TreeSet['origin'],
  surveyed: readonly string[] | null = null,
): TreeSet {
  const plane = treePlane(origin)
  return treeSet(trees.length, origin, (i, tree) => {
    const listed = trees[i]
    ;[tree.east, tree.north] = plane.offset(listed.lng, listed.lat)
    tree.height = listed.heightMeters
    tree.crownWidth = listed.crownWidthMeters
    if (listed.crownWidthMeters !== null) tree.crownFrom = 'measured'
    if (listed.crownBaseMeters != null) tree.crownBase = Math.min(1, listed.crownBaseMeters / listed.heightMeters)
    tree.dbhCm = listed.dbhCm
    tree.species = listed.species && packageSpecies(listed.species)
    tree.growth = 'tree'
    tree.found = 'listed'
    tree.surveyed = surveyed
  })
}
