/**
 * The crowns of a LiDAR survey (`crowns.ts`) as the shared tree record (`src/lib/trees/treeRecord.ts`), one set a
 * survey. Heights, places and crowns, with the shape a fitted crown has (`crownProfile.ts`), are the survey's. Species
 * and state are not known: what a crown is drawn as is chosen where it is drawn, and a simulated death is laid over
 * with `treesWith` as a rule's. DOM-free and network-free.
 */
import { treeSet, type TreeSet } from '@/lib/trees/treeRecord'
import type { Crown } from './forestScene'

/** `datum` is the absolute height the survey's own heights are measured from. */
export function crownTrees(
  [lng, lat]: readonly [number, number],
  datum: number,
  { days, trees }: { days: readonly string[]; trees: readonly Crown[] },
): TreeSet {
  return treeSet(trees.length, { lng, lat }, (i, tree) => {
    const [east, north, base, height, width, shape] = trees[i]
    tree.east = east
    tree.north = north
    tree.foot = datum + base
    tree.height = height
    tree.crownWidth = width
    tree.crownFrom = 'measured'
    tree.crownShape = shape ?? null
    tree.growth = 'tree'
    tree.found = 'detected'
    tree.surveyed = days
  })
}
