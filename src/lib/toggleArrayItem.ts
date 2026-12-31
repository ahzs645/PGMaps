/** A copy of `items` with `item` added, or removed when it is there. */
export function toggleArrayItem<T>(items: readonly T[], item: T): T[] {
  return items.includes(item) ? items.filter((current) => current !== item) : [...items, item]
}
