import { matchTrees, type Spot } from './match'

/**
 * The numbers given to trees so far. A number is never changed or used again: a tree that a later build does not find
 * keeps its line here, so a photo or a visit that names it still means something.
 */
export type Numbered = Spot & {
  number: number
  /** The release that gave the number, and the last one to find the tree. */
  since: string
  seen: string
}

/** Gives each tree the number it had, by where it stands, and the rest the next ones along. */
export function numberTrees(ledger: Numbered[], trees: Spot[], release: string) {
  const held = matchTrees(trees, ledger)
  let next = ledger.reduce((most, { number }) => Math.max(most, number), 0) + 1
  const kept = ledger.map((one) => ({ ...one }))
  const numbers = trees.map(({ x, y, width }, i) => {
    if (held[i] >= 0) {
      kept[held[i]].seen = release
      return kept[held[i]].number
    }
    kept.push({ x, y, width, number: next, since: release, seen: release })
    return next++
  })
  return { numbers, ledger: kept }
}
