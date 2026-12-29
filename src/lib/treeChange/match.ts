import type { Grid, Tree } from './detect'

export type Spot = { x: number; y: number; width: number }

/** Metres two tops may be apart and still be one tree: half the wider crown, and 2 m for the smallest. */
export const allowance = (a: Spot, b: Spot) => Math.max(2, Math.max(a.width, b.width) / 2)

/**
 * Pairs the spots in two lists that are the same tree, the closest first for their size, each used once. Gives each of
 * `a` its place in `b`, or -1. `slack` stretches how far apart they may be.
 */
export function matchTrees(a: Spot[], b: Spot[], slack = 1): number[] {
  const SIDE = 8
  const squares = new Map<string, number[]>()
  b.forEach(({ x, y }, i) => {
    const key = `${Math.floor(x / SIDE)},${Math.floor(y / SIDE)}`
    const held = squares.get(key)
    if (held) held.push(i)
    else squares.set(key, [i])
  })
  const pairs: { i: number; j: number; apart: number }[] = []
  a.forEach((one, i) => {
    const [sx, sy] = [Math.floor(one.x / SIDE), Math.floor(one.y / SIDE)]
    for (let dx = -2; dx <= 2; dx++)
      for (let dy = -2; dy <= 2; dy++)
        for (const j of squares.get(`${sx + dx},${sy + dy}`) ?? []) {
          const apart = Math.hypot(one.x - b[j].x, one.y - b[j].y) / (allowance(one, b[j]) * slack)
          if (apart <= 1) pairs.push({ i, j, apart })
        }
  })
  pairs.sort((p, q) => p.apart - q.apart || p.i - q.i || p.j - q.j)
  const matched = a.map(() => -1)
  const taken = new Set<number>()
  for (const { i, j } of pairs)
    if (matched[i] < 0 && !taken.has(j)) {
      matched[i] = j
      taken.add(j)
    }
  return matched
}

/**
 * `standing` in both surveys, `gone` or `new` where the canopy says so too, and `unclear` where a top has no partner but
 * the canopy hardly changed: crowns that merged, split or leaned.
 */
export const FATES = ['standing', 'gone', 'new', 'unclear'] as const
export type Fate = (typeof FATES)[number]
/** The order they are drawn in, what changed on top. */
export const DRAWN: Fate[] = ['standing', 'unclear', 'new', 'gone']

/** Whether most of a crown is missing from another survey: the canopy there is under half this tree's height. */
export function missing(tree: Tree, other: Grid, most = 0.7) {
  let low = 0
  for (const cell of tree.cells) {
    // Not surveyed is not the same as not there.
    if (Number.isNaN(other.cells[cell])) return false
    if (other.cells[cell] < tree.height / 2) low++
  }
  return low >= most * tree.cells.length
}

export type Change = { before: number; after: number; fate: Fate }

/** Every tree in either survey once, with its place in each, -1 for not found. */
export function compare(
  before: { trees: Tree[]; grid: Grid },
  after: { trees: Tree[]; grid: Grid },
  { slack = 1, most = 0.7 } = {},
): Change[] {
  const matched = matchTrees(before.trees, after.trees, slack)
  const found = new Set(matched)
  return [
    ...before.trees.map(
      (tree, i): Change => ({
        before: i,
        after: matched[i],
        fate: matched[i] >= 0 ? 'standing' : missing(tree, after.grid, most) ? 'gone' : 'unclear',
      }),
    ),
    ...after.trees.flatMap((tree, i): Change[] =>
      found.has(i) ? [] : [{ before: -1, after: i, fate: missing(tree, before.grid, most) ? 'new' : 'unclear' }],
    ),
  ]
}
