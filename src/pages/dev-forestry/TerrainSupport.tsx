import type { MapTerrainProps } from '@/components/ui/map-layers'
import { EyeLevelTerrain } from '@pgmaps/geo-toolkit/eye-level/react'

import { MAX_DEM_ZOOM, TERRAIN_ATTRIBUTION, TERRARIUM_TILE_URL } from '@/lib/forestry/terrain/terrain'

/** PGMaps' elevation tiles: the open Terrarium set the analysis decodes, to its finest zoom. */
const DEM: MapTerrainProps['dem'] = {
  tiles: [TERRARIUM_TILE_URL],
  encoding: 'terrarium',
  maxZoom: MAX_DEM_ZOOM,
  attribution: TERRAIN_ATTRIBUTION,
}

/**
 * Puts the same elevation data the analysis uses onto the map, as relief
 * shading and as 3D terrain, under the toolkit's eye-level sky (`EYE_LEVEL_SKY`;
 * distance haze is `hazeRings`).
 *
 * Sharing one DEM matters for drive mode: the ridge that hides a block in the
 * numbers is then the same ridge that hides it on screen. The pale plan-map
 * background reads as snow at eye level, so the base ground changes with terrain
 * on; water and mapped land-cover layers retain their meaning.
 */
export function TerrainSupport({
  terrain = false,
  ...props
}: Pick<MapTerrainProps, 'terrain' | 'hillshade' | 'exaggeration' | 'hillshadeIntensity'>) {
  return (
    <EyeLevelTerrain
      {...props}
      terrain={terrain}
      id="forestry"
      dem={DEM}
      terrainGroundColor="#798564"
      hillshadeShadowColor="#1e293b"
      hillshadeHighlightColor="#f8fafc"
    />
  )
}
