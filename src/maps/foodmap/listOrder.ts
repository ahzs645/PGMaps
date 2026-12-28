/** The orders of the Food map's list, on the website and in PGMaps Field. Kept free of DOM and network access. */
import type { FoodSortOrder } from './types'

export const FOOD_SORT_OPTIONS: readonly { value: FoodSortOrder; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'violations', label: 'Most violations' },
  { value: 'recent', label: 'Recently inspected' },
]
export const DEFAULT_FOOD_SORT: FoodSortOrder = 'name'

type Counted = {
  /** Over the period the map shows. */
  inspections: number
  violations: number
  critical: number
  /** The latest inspection of all, in milliseconds. */
  latest: number
}
/** What a facility is ranked by, the first difference deciding and the highest first; equal ones go by name. */
export function foodRank(order: Exclude<FoodSortOrder, 'name'>, food: Counted): number[] {
  // An uninspected facility has no count, so it follows one inspected without a violation.
  return order === 'violations' ? [food.inspections ? 1 : 0, food.violations, food.critical] : [food.latest]
}
export function compareRanks(a: readonly number[], b: readonly number[]) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i] - a[i]
  return 0
}
