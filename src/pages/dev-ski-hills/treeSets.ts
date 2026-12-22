/**
 * A hill's trees as the shared tree record (`src/lib/trees/treeRecord.ts`), read over what is already in memory: the
 * map's tree file and the ride's trees. The files and the arrays drawn from them stay as they are.
 *
 * Both come from one detection (`treetops.py`): the tops of a LiDAR canopy, so a tree's place and height are measured.
 * Its crown is a rule of that height (`crown_radius` there), and its species, whether it is alive, its stem's
 * diameter and the day it was flown are not known. DOM-free and network-free.
 */
import { inverseMercator } from '@/lib/mapSheet/scale'
import { treeSet, type TreeRecord, type TreeSet } from '@/lib/trees/treeRecord'
import type { Forest } from './forest'
import type { RideHillTree } from './rideScene'

/** Web Mercator's width round the world, metres at the equator. */
const WORLD_M = 2 * Math.PI * 6_378_137

function detected(tree: TreeRecord, foot: number, height: number, crownRadius: number) {
  tree.foot = foot
  tree.height = height
  tree.crownWidth = crownRadius * 2
  tree.crownFrom = 'rule'
  tree.growth = 'tree'
  tree.found = 'detected'
}

/** The map's trees, in the file's order, from the north-west corner of the ground they cover. */
export function mapTrees({ count, origin: [x0, y0], x, y, foot, height, crown }: Forest): TreeSet {
  const [lng, lat] = inverseMercator((x0 - 0.5) * WORLD_M, (0.5 - y0) * WORLD_M)
  const metres = WORLD_M * Math.cos((lat * Math.PI) / 180)
  return treeSet(count, { lng, lat }, (i, tree) => {
    tree.east = x[i] * metres
    tree.north = -y[i] * metres
    detected(tree, foot[i], height[i], crown[i])
  })
}

/** The ride's trees about a point of the hill, on the hill's own grid. */
export function rideTrees(
  trees: readonly Pick<RideHillTree, 'x' | 'z' | 'heightM' | 'crownM'>[],
  centre: { x: number; z: number },
  origin: TreeSet['origin'],
  groundAt: (x: number, z: number) => number,
): TreeSet {
  return treeSet(trees.length, origin, (i, tree) => {
    const { x, z, heightM, crownM } = trees[i]
    tree.east = x - centre.x
    tree.north = centre.z - z
    detected(tree, groundAt(x, z), heightM, crownM)
  })
}
