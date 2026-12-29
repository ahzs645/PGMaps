/**
 * The road's selected station, held outside React state. A hover along the road changes it every
 * frame; held in the page's state, each step re-rendered the whole designer (about 670 components
 * and two commits a step in a dev build). Here only what subscribes follows it: the page's
 * `LiveStationRoot` and the panes that read `useStationView` (`roadStation.tsx`).
 *
 * Kept free of DOM and React so the rule is testable on its own.
 */
export interface StationStore {
  /** The station asked for, as set: a typed or jumped-to chainage, not snapped to a calculated station. */
  get(): number
  /** Sets the station, or derives it from the previous one. An unchanged value notifies nobody. */
  set(next: number | ((previous: number) => number)): void
  /** Calls `listener` after each change; returns the unsubscribe. */
  subscribe(listener: () => void): () => void
}

export function createStationStore(initial = 0): StationStore {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(next) {
      const resolved = typeof next === 'function' ? next(value) : next
      if (Object.is(resolved, value)) return
      value = resolved
      for (const listener of [...listeners]) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
