/**
 * Which of the person's terrain rasters (a bare earth, a hillshade or a slope) the plan's Terrain
 * rasters layer draws, and how a bare earth is drawn: remembered in this browser while the source is
 * kept. Nothing is built in, so there may be none; a source that is gone falls back to the newest of
 * the person's.
 */
import { useCallback, useState } from 'react'
import { useMyRasterSources } from '@/components/raster-data/myRasterSources'
import { BARE_EARTH_LOOKS, terrainLookFor, type TerrainLook } from '@/lib/rasterSources/terrain'
import type { RasterTheme } from '@/lib/rasterSources/types'

/** What the Terrain rasters layer offers. */
export const TERRAIN_DATA_THEMES: readonly RasterTheme[] = ['terrain']

const STORAGE_KEY = 'pgmaps-road-terrain-data'

interface Stored {
  id: string | null
  look: TerrainLook
}

function readStored(): Stored {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as { id?: unknown; look?: unknown } | null
    return {
      id: typeof value?.id === 'string' ? value.id : null,
      look: BARE_EARTH_LOOKS.includes(value?.look as TerrainLook) ? (value!.look as TerrainLook) : 'relief',
    }
  } catch {
    return { id: null, look: 'relief' }
  }
}

export function useTerrainDataSource() {
  const mine = useMyRasterSources()
  const [stored, setStored] = useState(readStored)
  const own = mine.sources.filter((s) => TERRAIN_DATA_THEMES.includes(s.theme))
  const source = own.find((s) => s.id === stored.id) ?? own.at(-1) ?? null
  const keep = useCallback((next: Stored) => {
    setStored(next)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // A browser that keeps nothing keeps the choice for this visit.
    }
  }, [])
  return {
    id: source?.id ?? '',
    source,
    /** How it is drawn: a bare earth's chosen look, anything else its own colours. */
    look: terrainLookFor(source, stored.look),
    files: source ? mine.filesFor(source.id) : undefined,
    setSource: (id: string) => keep({ ...stored, id }),
    setLook: (look: TerrainLook) => keep({ ...stored, look }),
  }
}
