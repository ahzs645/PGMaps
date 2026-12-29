import type { Fate } from './match'

type LonLat = [longitude: number, latitude: number]
type Judged = { right: number; wrong: number }

/** Land under canopy of 3 m or more: hectares looked at in both surveys, under trees in each, lost and gained. */
export type Canopy = { looked: number; was: number; is: number; lost: number; gained: number }

export type Community = {
  name: string
  bbox: [west: number, south: number, east: number, north: number]
  canopy: Canopy
  /** Trees with numbers, by what happened to them. */
  trees: Record<Fate, number>
}

/**
 * The published file for a city: `public/data/trees/<city>.json`. The trees are beside it in `<city>.pmtiles`, one
 * point each in the layer `trees`, with the properties in `TreePoint`. See docs/tree-change.md.
 */
export type TreeCity = {
  schema: 'tree-change-v2'
  city: string
  name: string
  release: string
  surveys: [number, number]
  /** LidarBC sheets read. */
  sheets: number
  bbox: [west: number, south: number, east: number, north: number]
  canopy: Canopy
  communities: Community[]
  /** Metres from a building or a street, or a tree on the city's list, within which each tree has a number. */
  town: number
  /** The trees with each fate, and the least and most of the runs with other settings. */
  counts: Record<Fate, { usual: number; least: number; most: number }>
  runs: number
  /** The city's own park trees: those with a top within 2.5 m in either survey, and of those, the ones gone since. */
  parkTrees: { listed: number; found: number; gone: number }
  /** Trees picked at random and judged by eye on the height pictures; the rest of `each` could not be told. */
  checked: { each: number; gone: Judged; new: Judged } | null
  /** How far apart the two surveys put the same bare ground, in metres: the middle, and nine in ten within. */
  ground: { middle: number; most: number }
  /** What people found on site, once someone has read and accepted it. */
  visits: { number: number; on: string; found: string; species?: string }[]
  /** The widest crowns that are gone, up to 40 in each community. */
  biggest: { number: number; point: LonLat; height: number; width: number; community: number }[]
  /**
   * Canopy by square: `size` metres to a side, `column` and `row` counted east and south from a UTM corner. Each list
   * holds one value a square, percent of the land looked at.
   */
  squares: {
    zone: number
    west: number
    north: number
    size: number
    /** Its place in `communities`. */
    community: number[]
    column: number[]
    row: number[]
    was: number[]
    is: number[]
    lost: number[]
    gained: number[]
  }
}

/** A tree in the tiles. Heights and width are in tenths of a metre; a survey without the tree is left out. */
export type TreePoint = {
  id: number
  fate: Fate
  was?: number
  is?: number
  width: number
  /** What the city's own list calls the tree nearest this top. */
  park?: string
}
/** The only zoom the tiles hold; the map stretches it further in. */
export const TREE_ZOOM = 14
