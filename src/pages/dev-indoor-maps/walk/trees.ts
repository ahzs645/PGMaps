/**
 * The campus's surveyed trees as the shared tree record, and what each is drawn as. The survey knows a conifer from a
 * broadleaf at most, never a species. No DOM.
 */
import type { DrawnAs } from '@/lib/engines/drawnTrees'
import { treeSet, type TreeSet } from '@/lib/trees/treeRecord'
import { TREE_FIELDS } from './world'

/** `trees` as a world holds them, and `zero`, the place that a scene counts its metres from: x and z. */
export const campusTrees = (trees: Float32Array, origin: TreeSet['origin'], zero: readonly number[]) =>
  treeSet(trees.length / TREE_FIELDS, origin, (i, tree) => {
    const at = i * TREE_FIELDS
    tree.east = trees[at] - zero[0]
    tree.north = zero[1] - trees[at + 2]
    tree.foot = trees[at + 1]
    tree.height = trees[at + 3]
    tree.crownWidth = 2 * trees[at + 4]
    tree.crownFrom = 'measured'
    tree.found = 'detected'
    tree.state = 'live'
  })

/** A drawing for each, the same one every time: spruce, pine and fir, or aspen and birch, as on the hill. */
export function drawnAs(trees: Float32Array, i: number): DrawnAs {
  const at = i * TREE_FIELDS
  const own = Math.abs(Math.round(trees[at] * 7.3 + trees[at + 2] * 3.1)) % 5
  const broad = trees[at + 5] === 2
  return broad ? { species: own < 2 ? 'birch' : 'aspen' } : { species: own < 3 ? 'spruce' : own < 4 ? 'pine' : 'fir' }
}
