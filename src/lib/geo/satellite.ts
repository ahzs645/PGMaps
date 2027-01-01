/** The imagery DevView, DevViewshed and the LiDAR basemaps already use. */
export const SATELLITE_TILES = [
  'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
]
export const SATELLITE_ATTRIBUTION = 'Imagery © Esri — Esri, Vantor, Earthstar Geographics, and the GIS User Community'

// The service can return a grey placeholder at z19 in rural BC.
// Let the map overzoom the last usable tiles.
export const SATELLITE_SOURCE = {
  tiles: SATELLITE_TILES,
  tileSize: 256,
  maxzoom: 18,
  attribution: SATELLITE_ATTRIBUTION,
}

/**
 * Esri's World Topographic Map (`TopoImagery`): contours, relief, roads and names drawn into the tiles, so it covers
 * the vector map, labels and all. The air dashboard and BCTS sales maps offered it before it was shared.
 */
export const TOPO_TILES = [
  'https://services.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
]
export const TOPO_SOURCE = {
  tiles: TOPO_TILES,
  tileSize: 256,
  maxzoom: 19,
  attribution: 'Tiles © Esri and the GIS User Community',
}
