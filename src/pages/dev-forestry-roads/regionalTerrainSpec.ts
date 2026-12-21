/** Shared extent, budget and metadata for the web loader and for Field
 * project files. A file records where to read the terrain on reopening. */
import { demTileRange, type Bounds } from '@/lib/forestry/terrain/terrain'
import { regionalCellM, REGIONAL_GROUND_ZOOM } from './groundLayers'
import type { TerrainMetadata } from './types'
/** Regional tiles one load reads at most in the browser; PGMaps Desktop reads more off the page. */
export const REGIONAL_MAX_TILES = 64

export function regionalTerrainSpec(bounds: Bounds, maxTiles = REGIONAL_MAX_TILES) {
  if (
    bounds.length !== 4 ||
    !bounds.every(Number.isFinite) ||
    bounds[0] >= bounds[2] ||
    bounds[1] >= bounds[3] ||
    bounds[0] < -180 ||
    bounds[2] > 180 ||
    bounds[1] < -85 ||
    bounds[3] > 85
  )
    throw Error('Choose a finite geographic terrain extent.')
  const range = demTileRange(bounds, REGIONAL_GROUND_ZOOM, 100)
  if (range.tileCount > maxTiles)
    throw Error(`Zoom in to a smaller area before loading regional terrain (maximum ${maxTiles} tiles).`)

  return {
    range,
    metadata: (missingTileCount = 0): TerrainMetadata => {
      const resolutionM = regionalCellM((bounds[1] + bounds[3]) / 2)
      return {
        kind: 'regional',
        name: `Regional Terrarium DEM · coarse screening · ${bounds.map((n) => n.toFixed(5)).join(',')}${missingTileCount ? ` · ${missingTileCount} missing tiles` : ''}`,
        resolutionM,
        epsg: 3857,
        verticalReference: 'Mixed-source regional DEM; vertical datum/accuracy unverified for design',
        sourceUrl: 'https://registry.opendata.aws/terrain-tiles/',
        bounds: [bounds[0], bounds[1], bounds[2], bounds[3]],
      }
    },
  }
}
