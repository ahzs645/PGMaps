/**
 * Ground for the relief lens's tools: a window of elevations round a place from Mapterhorn's tiles,
 * read in the browser through one shared loader (decoded tiles kept, reads shared and capped).
 * The arithmetic on the window is DOM-free; the phone app passes `loadGroundWindow` a reader of its own.
 */
import { loadGroundWindow, type GroundWindow } from '@pgmaps/geo-toolkit/terrain/dem-grid'
import {
  createDemTileLoader,
  decodeDemImage,
  fetchDemTile,
} from '@pgmaps/geo-toolkit/map/layers/terrain-analysis-tiles'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'

export const readGroundTile = createDemTileLoader({ fetchTile: fetchDemTile, decodeImage: decodeDemImage })

/** Elevations within `radiusMeters` of a place, at the finest detail there is; null with no ground there. */
export function readGround(
  center: readonly [lng: number, lat: number],
  radiusMeters: number,
  options: { signal?: AbortSignal; maxCells?: number; maxZoom?: number } = {},
): Promise<GroundWindow | null> {
  return loadGroundWindow({ dem: MAPTERHORN_DEM, center, radiusMeters, load: readGroundTile, ...options })
}
