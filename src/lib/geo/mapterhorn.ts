/**
 * Mapterhorn's open elevation tiles, the fine terrain PGMaps draws in 3D (the regional Terrarium
 * tiles stop near 20 m). Free of DOM and MapLibre so any surface can read it.
 */
export const MAPTERHORN_DEM = {
  tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'],
  encoding: 'terrarium' as const,
  tileSize: 512,
  maxZoom: 15,
  attribution: '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>',
}
