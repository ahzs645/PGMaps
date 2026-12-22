import { useEffect, useState } from 'react'
import type { SkylinePeak } from '@pgmaps/geo-toolkit/terrain/skyline'
import { readPeaks } from './peaks'

const NONE: SkylinePeak[] = []

/**
 * Named summits within range of a place, for `useSkyline`'s `peaks`. The list keeps its identity
 * while the place stands; a failure leaves the skyline unnamed and says why.
 */
export function usePeaks({
  observer,
  rangeKm = 100,
  enabled = true,
}: {
  observer: { lng: number; lat: number } | null
  rangeKm?: number
  enabled?: boolean
}): { peaks: SkylinePeak[]; error: string | null } {
  const [state, setState] = useState<{ peaks: SkylinePeak[]; error: string | null }>({ peaks: NONE, error: null })
  const lng = observer?.lng,
    lat = observer?.lat
  useEffect(() => {
    if (!enabled || lng === undefined || lat === undefined) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      readPeaks({
        center: [lng, lat],
        radiusMeters: rangeKm * 1000,
        fetch: (url, init) => fetch(url, init),
        signal: controller.signal,
      }).then(
        (peaks) => setState({ peaks, error: null }),
        (error: unknown) => {
          if (!controller.signal.aborted)
            setState({ peaks: NONE, error: error instanceof Error ? error.message : String(error) })
        },
      )
    }, 150)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [lng, lat, rangeKm, enabled])
  return enabled && observer ? state : { peaks: NONE, error: null }
}
