import { useEffect, useMemo, useState } from 'react'
import { readGround } from '@/features/relief-lens/ground'
import type { Frame } from '@/lib/drillholes/geometry'
import { groundToRead, surfaceOf, surfaceReader } from '@/lib/drillholes/ground'
import type { Site } from '@/lib/drillholes/sites'
import type { GroundWindow } from '@pgmaps/geo-toolkit/terrain/dem-grid'

/** Faults run for kilometres, and how one bends over the hills tells its slope: wider ground than the holes need. */
const RADIUS_M = 8000
const MOST_CELLS = 256

/** The ground's height for kilometres round the holes, in their own metres. Null until read. */
export function useFaultGround(sites: readonly Site[] | null, frame: Frame) {
  const [read, setRead] = useState<{ sites: readonly Site[]; window: GroundWindow } | null>(null)
  useEffect(() => {
    const wanted = sites && groundToRead(sites)
    if (!sites || !wanted) return
    const stop = new AbortController()
    readGround(wanted.center, RADIUS_M, { signal: stop.signal, maxCells: MOST_CELLS })
      .then((window) => {
        if (window && !stop.signal.aborted) setRead({ sites, window })
      })
      .catch(() => {
        // Without it, a fault whose slope nothing else gives is taken as upright.
      })
    return () => stop.abort()
  }, [sites])
  return useMemo(
    () => (read && read.sites === sites ? surfaceReader(surfaceOf(read.window, frame)) : null),
    [read, sites, frame],
  )
}
