/**
 * Basemaps the map can draw under the issued road.
 *
 * - Online: OpenFreeMap's Liberty style (OpenStreetMap data, no key or account). It needs a
 *   connection; MapLibre Native's ambient cache may still show tiles already seen, but nothing is
 *   promised offline.
 * - A PMTiles archive kept on the phone, read by MapLibre Native through `pmtiles://file://…`. A
 *   raster archive (PNG, JPEG, WebP) is drawn as it is. A vector archive is drawn with a plain style
 *   that assumes the Protomaps basemap layer names (`earth`, `water`, `landuse`, `roads`,
 *   `boundaries`); an archive built with other layer names draws only the background, and the
 *   basemap picker says so. PMTiles sources are not part of MapLibre's offline packs, so the archive
 *   is the app's file: imported here or downloaded with its own OpenMapTiles style in offline/.
 *
 * Pure: no DOM, React Native or network access.
 */
import type { PmtilesTileType } from './pmtilesHeader'

export const ONLINE_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty'
/** OpenFreeMap's dark style, for a phone in dark appearance. Same data, glyphs and credit. */
export const ONLINE_DARK_STYLE_URL = 'https://tiles.openfreemap.org/styles/dark'
export const onlineStyleUrl = (dark: boolean) => (dark ? ONLINE_DARK_STYLE_URL : ONLINE_STYLE_URL)
export const ONLINE_STYLE_CREDIT = 'OpenFreeMap © OpenMapTiles, data © OpenStreetMap contributors'
/**
 * The font the app's own labels (station ticks, checks) are set in on the online map. A symbol layer
 * that names none asks the style's glyph server for MapLibre's default stack (Open Sans, Arial
 * Unicode MS), which OpenFreeMap does not hold: the request answers 404 and no label draws. Liberty's
 * own layers use Noto Sans.
 */
export const ONLINE_LABEL_FONT = ['Noto Sans Regular']

const BACKGROUND = '#ece8df'

/** A MapLibre style for a local PMTiles archive at a `file://` URI. */
export function pmtilesStyle(fileUri: string, tileType: PmtilesTileType | string): object {
  const url = `pmtiles://${fileUri}`
  const background = { id: 'background', type: 'background', paint: { 'background-color': BACKGROUND } }
  if (tileType === 'png' || tileType === 'jpeg' || tileType === 'webp')
    return {
      version: 8,
      sources: { local: { type: 'raster', url, tileSize: 256 } },
      layers: [background, { id: 'local', type: 'raster', source: 'local' }],
    }
  if (tileType === 'mvt')
    return {
      version: 8,
      sources: { local: { type: 'vector', url } },
      layers: [
        background,
        { id: 'earth', type: 'fill', source: 'local', 'source-layer': 'earth', paint: { 'fill-color': '#f2efe6' } },
        {
          id: 'landuse',
          type: 'fill',
          source: 'local',
          'source-layer': 'landuse',
          paint: { 'fill-color': '#d9e7cf', 'fill-opacity': 0.6 },
        },
        { id: 'water', type: 'fill', source: 'local', 'source-layer': 'water', paint: { 'fill-color': '#a9cbe0' } },
        {
          id: 'boundaries',
          type: 'line',
          source: 'local',
          'source-layer': 'boundaries',
          paint: { 'line-color': '#9a8fb0', 'line-width': 1, 'line-dasharray': [3, 2] },
        },
        {
          id: 'roads',
          type: 'line',
          source: 'local',
          'source-layer': 'roads',
          paint: { 'line-color': '#8a7f72', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.5, 16, 3] },
        },
      ],
    }
  throw Error(`The map cannot draw ${tileType} tiles from a PMTiles archive.`)
}

/** What a local archive's basemap row says about how it is drawn. */
export function pmtilesNote(tileType: string): string {
  if (tileType === 'mvt') return 'Vector tiles, drawn assuming the Protomaps basemap layers.'
  if (tileType === 'png' || tileType === 'jpeg' || tileType === 'webp') return 'Raster tiles, drawn as they are.'
  return 'This archive’s tiles cannot be drawn.'
}
