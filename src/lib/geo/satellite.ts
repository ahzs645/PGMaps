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
