/**
 * The shared tree record (`src/lib/trees/treeRecord.ts`) as the trees of a live scene. The record says what is known of
 * a tree; an engine must be told what to draw. The page says which species a tree is drawn as, which the record may not
 * know, and a width nobody knows is drawn at the species' own. DOM-free and network-free.
 */
import type { TreeRecord, TreeSet } from '@/lib/trees/treeRecord'
import { unknownTree } from '@/lib/trees/treeRecord'
import type { LiveTree, LiveTrees } from './liveScene'
import { PACKAGE_SPECIES, type PackageSpeciesId } from './packageSpecies'

/**
 * What a tree is drawn as. `young` draws its species' young form, crowned to the ground. `drawing` names one of the
 * engine's drawings; an engine without it draws the species.
 */
export type DrawnAs = { species: PackageSpeciesId; young?: boolean; drawing?: string }

/**
 * `trees` for `buildLiveScene`. Each is worked out when the builder reads it, into one object used again for the next,
 * so a scene of many thousands makes none for each.
 */
export function drawnTrees(trees: TreeSet, drawAs: (tree: TreeRecord, i: number) => DrawnAs): LiveTrees {
  const record = unknownTree()
  const drawn: LiveTree = { east: 0, north: 0, height: 0, crownWidth: 0, species: 'spruce' }
  return {
    length: trees.length,
    at(i) {
      const tree = trees.at(i, record)
      const { species, young, drawing } = drawAs(tree, i)
      drawn.east = tree.east
      drawn.north = tree.north
      drawn.foot = tree.foot
      drawn.height = tree.height
      drawn.crownWidth = tree.crownWidth ?? tree.height * PACKAGE_SPECIES[species].crownRatio
      drawn.crownBase = tree.crownBase
      drawn.crownShape = tree.crownShape
      drawn.dbhCm = tree.dbhCm
      drawn.species = species
      drawn.drawing = drawing
      drawn.form = tree.growth === 'shrub' ? 'shrub' : young ? 'young' : undefined
      drawn.state = tree.state
      drawn.found = tree.found
      return drawn
    },
  }
}
