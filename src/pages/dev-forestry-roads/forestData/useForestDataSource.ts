/**
 * Which raster the plan's Forest data layer draws, and its year: remembered in this browser, a source
 * of the person's while it is kept. A source that is gone falls back to the first readable one.
 */
import { useCallback, useState } from 'react'
import { useMyRasterSources } from '@/components/raster-data/myRasterSources'
import { rasterSource } from '@/lib/rasterSources/catalogue'
import type { RasterTheme } from '@/lib/rasterSources/types'

/** What the Forest data layer offers; canopy height has its own layer. */
export const FOREST_DATA_THEMES: readonly RasterTheme[] = [
  'biomass',
  'forest-loss',
  'land-cover',
  'forest-age',
  'embedding',
  'other',
]
export const DEFAULT_FOREST_DATA_SOURCE = 'esa-cci-biomass'

const STORAGE_KEY = 'pgmaps-road-forest-data'

function readStored(): { id: string; year?: number } {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as { id?: unknown; year?: unknown } | null
    return typeof value?.id === 'string'
      ? { id: value.id, ...(Number.isInteger(value.year) ? { year: value.year as number } : {}) }
      : { id: DEFAULT_FOREST_DATA_SOURCE }
  } catch {
    return { id: DEFAULT_FOREST_DATA_SOURCE }
  }
}

export function useForestDataSource() {
  const mine = useMyRasterSources()
  const [stored, setStored] = useState(readStored)
  const found = rasterSource(stored.id, mine.sources)
  const usable = !!found && found.access.kind !== 'none' && FOREST_DATA_THEMES.includes(found.theme)
  const id = usable ? stored.id : DEFAULT_FOREST_DATA_SOURCE
  const source = rasterSource(id, mine.sources)
  // A year the source does not have takes its latest.
  const year = source?.years
    ? source.years.includes(stored.year ?? -1)
      ? stored.year
      : source.years.at(-1)
    : undefined
  const keep = useCallback((next: { id: string; year?: number }) => {
    setStored(next)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // A browser that keeps nothing keeps the choice for this visit.
    }
  }, [])
  return {
    id,
    source,
    year,
    files: mine.filesFor(id),
    setSource: (next: string) => keep({ id: next }),
    setYear: (next: number) => keep({ id, year: next }),
  }
}
