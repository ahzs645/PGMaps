/**
 * One record of a tree, whichever survey, list or rule it comes from: where it stands, how big it is, what is known of
 * it and how that is known.
 *
 * - **Not known is said, never filled in.** Every fact but a tree's place and height may be null. A width or a state
 *   that a rule gave rather than a survey says so (`crownFrom`, `stateFrom`). What a tree without a surveyed species is
 *   *drawn* as is the drawing page's choice and is never written back here.
 * - **A set is read, not copied** (`TreeSet`). It gives its `i`th tree on asking, straight from the arrays, file or list
 *   its source already holds, in that source's order. Handing `at` the same record each time reads hundreds of
 *   thousands of trees without making an object for each.
 * - **What is learnt later is laid over** (`treesWith`): a fire, a second survey or a simulation gives a new set over
 *   the same trees. The source is never changed.
 * - **Two dates are two sets**, each with its own `surveyed` days. Trees are not matched from one survey to the next.
 *
 * Each source's reader sits beside that source. DOM-free and network-free.
 */
import type { PackageSpeciesId } from '@/lib/engines/packageSpecies'
import type { CrownProfile } from '@/lib/forestry/crownGeometry'
import { inverseMercator, mercatorX, mercatorY } from '@/lib/mapSheet/scale'

export type TreeState = 'live' | 'dead'
/** Whether a fact was measured on this tree or is a rule's (a crown from the height, a death from a fire's outline). */
export type TreeBasis = 'measured' | 'rule'
/**
 * How the tree itself was found:
 * - `detected`: in a LiDAR survey, where it stands
 * - `listed`: in a list of single trees someone supplied
 * - `inventory`: placed by a rule from a stand's inventory record
 * - `regional`: placed by a rule from the region's usual stand
 *
 * The last two are not trees anyone saw: their place, height and species are the rule's.
 */
export type TreeFound = 'detected' | 'listed' | 'inventory' | 'regional'

export type TreeRecord = {
  /** Metres east and north of the set's origin (`treePlane`). */
  east: number
  north: number
  /** Absolute height of the ground at its foot, metres. */
  foot: number | null
  /** Metres. */
  height: number
  /** Crown across, metres. */
  crownWidth: number | null
  crownFrom: TreeBasis | null
  /** Height up the stem where the crown starts, 0 to 1. */
  crownBase: number | null
  /** How far the crown reaches each way, relative to `crownWidth`. */
  crownShape: CrownProfile | null
  /** Diameter at breast height, centimetres. */
  dbhCm: number | null
  species: PackageSpeciesId | null
  state: TreeState | null
  stateFrom: TreeBasis | null
  growth: 'tree' | 'shrub' | null
  found: TreeFound | null
  /** The day or days the survey was flown or walked (`2021-11-22`), in order. */
  surveyed: readonly string[] | null
}

export type TreeSet = {
  readonly length: number
  /** The place `east` and `north` are measured from. */
  readonly origin: { lng: number; lat: number }
  /** The `i`th tree, written into `into` when given, else a new record. */
  readonly at: (i: number, into?: TreeRecord) => TreeRecord
}

/** A record with nothing known: what `at` writes a tree into, and starts each one from. */
export function unknownTree(): TreeRecord {
  return clear({} as TreeRecord)
}

function clear(tree: TreeRecord): TreeRecord {
  tree.east = 0
  tree.north = 0
  tree.foot = null
  tree.height = 0
  tree.crownWidth = null
  tree.crownFrom = null
  tree.crownBase = null
  tree.crownShape = null
  tree.dbhCm = null
  tree.species = null
  tree.state = null
  tree.stateFrom = null
  tree.growth = null
  tree.found = null
  tree.surveyed = null
  return tree
}

/** A set over a source: `read` writes what the source knows of its `i`th tree, and the rest stays null. */
export function treeSet(
  length: number,
  origin: TreeSet['origin'],
  read: (i: number, tree: TreeRecord) => void,
): TreeSet {
  return {
    length,
    origin,
    at(i, into) {
      const tree = into ? clear(into) : unknownTree()
      read(i, tree)
      return tree
    },
  }
}

/** The same trees with more known of them: `learn` may write to the record it is given, which is never the source's. */
export function treesWith(trees: TreeSet, learn: (tree: TreeRecord, i: number) => void): TreeSet {
  return {
    length: trees.length,
    origin: trees.origin,
    at(i, into) {
      const tree = trees.at(i, into)
      learn(tree, i)
      return tree
    },
  }
}

/**
 * The flat ground round an origin that `east` and `north` are read on: Web Mercator at the origin's scale, the plane
 * `localFrame` (`src/lib/geo/sceneCamera.ts`) uses with a map. A source with a flat grid of its own (a UTM grid) may take that
 * as the plane, and is then out by the two grids' difference in scale and bearing.
 */
export function treePlane({ lng, lat }: TreeSet['origin']) {
  const x0 = mercatorX(lng)
  const y0 = mercatorY(lat)
  const scale = Math.cos((lat * Math.PI) / 180)
  return {
    lngLat: (east: number, north: number): [lng: number, lat: number] =>
      inverseMercator(x0 + east / scale, y0 + north / scale),
    offset: (toLng: number, toLat: number): [east: number, north: number] => [
      (mercatorX(toLng) - x0) * scale,
      (mercatorY(toLat) - y0) * scale,
    ],
  }
}
