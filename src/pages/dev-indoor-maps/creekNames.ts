import type { Map as MapGL } from 'maplibre-gl'

const CREEKS = 'waterway_label'
const WATER = 'watername_ocean'

/** The light basemap's lowest road. Relief and imagery go under it, where the creeks' names used to mark the place. */
export const LOWEST_ROAD = 'tunnel_service_case'

/**
 * Puts the creeks' names over the light basemap's roads, with the rest of its names, as in the dark one. On 3D ground
 * MapLibre draws the flat layers of each tile into one texture, and a label between them makes it two, 21 MB each.
 */
export function raiseCreekNames(map: Pick<MapGL, 'getLayer' | 'getLayersOrder' | 'moveLayer'>) {
  if (!map.getLayer(CREEKS) || !map.getLayer(WATER)) return
  const order = map.getLayersOrder()
  if (order.indexOf(CREEKS) < order.indexOf(WATER) - 1) map.moveLayer(CREEKS, WATER)
}
