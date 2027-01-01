import { useEffect, useState } from 'react'
import type { HillFloodlights, SkiItem } from './skiHill'
import type { WinterHill } from './winterHill'

/**
 * Reads the hill behind the route planner and the ride from its ride package, with the code that draws them, once one
 * is asked for. Null `ridePackage`: the hill has none.
 */
export function useWinterHill(
  items: readonly SkiItem[],
  ridePackage: string | null,
  wanted: boolean,
  floodlights?: HillFloodlights,
) {
  const [winter, setWinter] = useState<WinterHill | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!wanted || winter || !ridePackage) return
    let gone = false
    import('./winterHill')
      .then(({ loadWinterHill }) => loadWinterHill(items, ridePackage, floodlights))
      .then(
        (loaded) => !gone && setWinter(loaded),
        (reason: unknown) => !gone && setError(reason instanceof Error ? reason.message : String(reason)),
      )
    return () => {
      gone = true
    }
  }, [wanted, winter, items, ridePackage, floodlights, attempt])

  return {
    winter,
    error,
    retry: () => {
      setError(null)
      setAttempt((n) => n + 1)
    },
  }
}
