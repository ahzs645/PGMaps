import { useCallback, useLayoutEffect, useRef } from 'react'

/** A native menu or map source can outlive the render that installed it.
 * Keep its handler stable while dispatching against the last committed view. */
export function useLiveAction<Args extends unknown[], Result>(action: (...args: Args) => Result) {
  const latest = useRef(action)
  useLayoutEffect(() => {
    latest.current = action
  }, [action])
  return useCallback((...args: Args) => latest.current(...args), [])
}
