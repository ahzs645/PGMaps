/**
 * Which of the person's terrain rasters (a bare earth, a hillshade or a slope) the plan's Terrain
 * rasters layer draws, and how a bare earth is drawn: remembered in this browser while the source is
 * kept (`terrainDataChoiceAtom`, `state/preferences.ts`). Nothing is built in, so there may be none; a source that is gone falls back to the newest of
 * the person's.
 */
import { useAtom } from '@effect/atom-react'
import { useMyRasterSources } from '@/components/raster-data/myRasterSources'
import { terrainLookFor, type TerrainLook } from '@/lib/rasterSources/terrain'
import type { RasterTheme } from '@/lib/rasterSources/types'
import { terrainDataChoiceAtom } from '../state/preferences'

/** What the Terrain rasters layer offers. */
export const TERRAIN_DATA_THEMES: readonly RasterTheme[] = ['terrain']

export function useTerrainDataSource() {
  const mine = useMyRasterSources()
  const [stored, keep] = useAtom(terrainDataChoiceAtom)
  const own = mine.sources.filter((s) => TERRAIN_DATA_THEMES.includes(s.theme))
  const source = own.find((s) => s.id === stored.id) ?? own.at(-1) ?? null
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
