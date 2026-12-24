import type { Mark } from './Underground'

/**
 * The depth under the pointer, in the log or in the 3D view, so that each shows it. Kept outside React:
 * it changes with every move of the mouse, and only those two draw it.
 */
export interface Pointing {
  get: () => Mark | null
  set: (at: Mark | null) => void
  subscribe: (listener: () => void) => () => void
}

export function createPointing(): Pointing {
  let now: Mark | null = null
  const listeners = new Set<() => void>()
  return {
    get: () => now,
    set: (at) => {
      if (at?.id === now?.id && at?.depth === now?.depth) return
      now = at
      listeners.forEach((listener) => listener())
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
