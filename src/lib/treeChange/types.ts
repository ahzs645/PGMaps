import type { Fate } from './match'

type Judged = { right: number; wrong: number }

/** The published file for one area: `public/data/trees/<area>.json`. See docs/tree-change.md. Lists hold one value a tree. */
export type TreeArea = {
  schema: 'tree-change-v1'
  area: string
  name: string
  release: string
  surveys: [number, number]
  /** What was read, for the credits. */
  sheet: string
  bbox: [number, number, number, number]
  /** Share of the surveyed land under canopy of 3 m or more in each survey, and hectares looked at in both. */
  canopy: { share: [number, number]; lost: number; gained: number; hectares: number }
  /** The number of trees with each fate, and the least and most of the runs with other settings. */
  counts: Record<Fate, { usual: number; least: number; most: number }>
  runs: number
  /** Share of the city's own park trees here with a tree found within 2.5 m. */
  parkTrees: { listed: number; found: number }
  /** Trees picked at random and judged by eye on the height pictures; the rest of `each` could not be told. */
  checked: { each: number; gone: Judged; new: Judged }
  /** How far apart the two surveys put the same bare ground, in metres: the middle, and nine in ten within. */
  ground: { middle: number; most: number }
  /** What people found on site, once someone has read and accepted it. */
  visits: { number: number; on: string; found: string; species?: string }[]
  trees: {
    number: number[]
    point: [number, number][]
    /** Metres in each survey; null where the tree was not found in it. */
    before: (number | null)[]
    after: (number | null)[]
    width: number[]
    fate: Fate[]
  }
}
