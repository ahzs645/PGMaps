/**
 * Mapterhorn's open elevation tiles, the fine terrain PGMaps draws in 3D (the regional Terrarium
 * tiles stop near 20 m). Free of DOM and MapLibre so any surface can read it.
 */
export const MAPTERHORN_DEM = {
  tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'],
  encoding: 'terrarium' as const,
  tileSize: 512,
  maxZoom: 15,
  /** Heights are rounded to 1/256 m at zoom 19 and twice as coarsely each zoom out: 6 cm at 15. */
  fullPrecisionZoom: 19,
  attribution: '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>',
}
