/**
 * Undo and redo for a route being edited: the present, the past (oldest first) and the future (the
 * next redo last), changed only by these pure steps. The same shape as `src/lib/state/undo.ts`'s
 * `UndoStacks`, so a tool on Effect atoms keeps a `RouteHistory` in one `keepAlive` atom and reads
 * its buttons with `undoStatusAtom`; a page on React state (the outdoors planner) and PGMaps Field
 * keep it in their own state. No dependency on either.
 *
 * DOM-free and Hermes-safe (`docs/route-tools.md`).
 */

export interface RouteHistory<T> {
  readonly past: readonly T[]
  readonly present: T
  readonly future: readonly T[]
}

/** Steps kept by default; the oldest go first. */
export const DEFAULT_HISTORY_LIMIT = 100

export function startHistory<T>(present: T): RouteHistory<T> {
  return { past: [], present, future: [] }
}

/**
 * Records `next` as a new step, clearing redo. The same value as the present records nothing (the
 * edit functions return the same array when nothing changed). `replace` changes the present without
 * a step: a drag's intermediate positions, which the drag's end then records.
 */
export function recordStep<T>(
  history: RouteHistory<T>,
  next: T,
  options: { limit?: number; replace?: boolean } = {},
): RouteHistory<T> {
  if (Object.is(next, history.present)) return history
  if (options.replace) return { ...history, present: next }
  const limit = Math.max(1, options.limit ?? DEFAULT_HISTORY_LIMIT)
  const past = [...history.past, history.present]
  return { past: past.length > limit ? past.slice(past.length - limit) : past, present: next, future: [] }
}

export function undoStep<T>(history: RouteHistory<T>): RouteHistory<T> {
  if (!history.past.length) return history
  return {
    past: history.past.slice(0, -1),
    present: history.past[history.past.length - 1],
    future: [...history.future, history.present],
  }
}

export function redoStep<T>(history: RouteHistory<T>): RouteHistory<T> {
  if (!history.future.length) return history
  return {
    past: [...history.past, history.present],
    present: history.future[history.future.length - 1],
    future: history.future.slice(0, -1),
  }
}

export const canUndo = (history: RouteHistory<unknown>) => history.past.length > 0
export const canRedo = (history: RouteHistory<unknown>) => history.future.length > 0
