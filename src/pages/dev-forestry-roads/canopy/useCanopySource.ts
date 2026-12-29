/**
 * Which canopy height source the plan draws: a catalogue source, remembered in this browser like the
 * colours, or one the person brought (`my:`), remembered while it is kept. A source that is gone
 * falls back to Meta CHM v2.
 */
import { useCallback, useState } from 'react'
import { useMyRasterSources } from '@/components/raster-data/myRasterSources'
import { rasterSource } from '@/lib/rasterSources/catalogue'

const STORAGE_KEY = 'pgmaps-road-canopy-source'
export const DEFAULT_CANOPY_SOURCE = 'meta-chm-v2'

function readStored(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? DEFAULT_CANOPY_SOURCE
  } catch {
    return DEFAULT_CANOPY_SOURCE
  }
}

export function useCanopySource() {
  const mine = useMyRasterSources()
  const [stored, setStored] = useState(readStored)
  const info = rasterSource(stored, mine.sources)
  // A source of the person's that is no longer kept (or files from an earlier visit) falls back.
  const source = info && info.access.kind !== 'none' && info.theme === 'canopy-height' ? stored : DEFAULT_CANOPY_SOURCE
  const setSource = useCallback((next: string) => {
    setStored(next)
    try {
      if (next === DEFAULT_CANOPY_SOURCE) localStorage.removeItem(STORAGE_KEY)
      else localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // A browser that keeps nothing keeps the choice for this visit.
    }
  }, [])
  return {
    source,
    sourceInfo: rasterSource(source, mine.sources),
    files: mine.filesFor(source),
    setSource,
  }
}
