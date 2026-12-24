import { useEffect, useMemo, useState } from 'react'
import type { GroundWindow } from '@pgmaps/geo-toolkit/terrain/dem-grid'
import { readGround } from '@/features/relief-lens/ground'
import type { HeightAt } from '@/lib/drillholes/geometry'
import { groundToRead, heightReader } from '@/lib/drillholes/ground'
import type { Site } from '@/lib/drillholes/sites'

/** Cells a side: a phone draws this many smoothly, and the elevation map is rarely finer over a report. */
const MOST_CELLS = 256
const FINEST_ZOOM = 13

export interface Ground {
  window: GroundWindow
  heightAt: HeightAt
}

/**
 * The ground over a report's holes, from the elevation tiles the app's 3D maps use. The tile squares are
 * all that is asked for, as with the basemap; the holes' positions are not sent. Null until read, and
 * where it cannot be.
 */
export function useGround(sites: readonly Site[]): Ground | null {
  const [read, setRead] = useState<{ sites: readonly Site[]; window: GroundWindow } | null>(null)
  useEffect(() => {
    const wanted = groundToRead(sites)
    if (!wanted) return
    const stop = new AbortController()
    readGround(wanted.center, wanted.radius, { signal: stop.signal, maxCells: MOST_CELLS, maxZoom: FINEST_ZOOM })
      .then((window) => {
        if (window && !stop.signal.aborted) setRead({ sites, window })
      })
      .catch(() => {
        // Offline or no tile: the holes are drawn over a flat grid instead.
      })
    return () => stop.abort()
  }, [sites])
  return useMemo(
    () => (read?.sites === sites ? { window: read.window, heightAt: heightReader(read.window) } : null),
    [read, sites],
  )
}
