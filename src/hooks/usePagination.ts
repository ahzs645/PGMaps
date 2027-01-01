import { useState } from 'react'

/** Bounded pages; changing a filter resets the view without a stale render. */
export function usePagination<T>(items: readonly T[], pageSize: number, resetKey: string, focusIndex = -1) {
  const first = focusIndex >= 0 && focusIndex < items.length ? Math.floor(focusIndex / pageSize) : 0
  const [position, setPosition] = useState({ key: resetKey, page: first, focusIndex })
  // Commit the new key as well as displaying page zero. Otherwise clearing a
  // search can resurrect the page saved under its previous (empty) key.
  const reset = position.key !== resetKey || (focusIndex >= 0 && position.focusIndex !== focusIndex)
  const next = reset ? first : position.page
  // A new map tap reveals its list row. Clearing it keeps that page in view.
  if (reset || position.focusIndex !== focusIndex) setPosition({ key: resetKey, page: next, focusIndex })
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize))
  const page = Math.min(next, pageCount - 1)
  return {
    page,
    pageCount,
    items: items.slice(page * pageSize, (page + 1) * pageSize),
    start: items.length ? page * pageSize + 1 : 0,
    end: Math.min(items.length, (page + 1) * pageSize),
    setPage: (next: number) =>
      setPosition({ key: resetKey, page: Math.max(0, Math.min(next, pageCount - 1)), focusIndex }),
  }
}
