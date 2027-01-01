/**
 * Basemaps the map can draw under the issued road.
 *
 * - Online: OpenFreeMap Positron, or Dark with readable names (darkStreets.ts). It needs a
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
import { rasterFor, reference, type Basemap } from '@/lib/mapApps/controls'
import { ONLINE_LABEL_FONT, ONLINE_BOLD_LABEL_FONT, ONLINE_STYLE_CREDIT } from '@/lib/fieldNotes/streetStyle'
import { DARK_STREETS } from './darkStreets'
import type { PmtilesTileType } from './pmtilesHeader'

export { mapAppearances, usesDarkMap, type MapAppearance } from '@/lib/mapApps/controls'

export const ONLINE_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'
export const isStreetStyle = (style: string | object) => style === ONLINE_STYLE_URL || style === DARK_STREETS
/** The online streets: a URL in light, the app's own copy in dark. */
export const onlineStreets = (dark: boolean) => (dark ? DARK_STREETS : ONLINE_STYLE_URL)
export { ONLINE_LABEL_FONT, ONLINE_STYLE_CREDIT } from '@/lib/fieldNotes/streetStyle'
export const streetCreditLinks = [
  { title: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' },
  { title: '© OpenMapTiles', url: 'https://openmaptiles.org/' },
  { title: 'OpenFreeMap', url: 'https://openfreemap.org/' },
]

export function mapImageCredit(style: string | object) {
  if (isStreetStyle(style)) return ONLINE_STYLE_CREDIT
  const sources =
    typeof style === 'object' ? (style as { sources?: Record<string, { attribution?: string }> }).sources : undefined
  const credits = Object.values(sources ?? {}).flatMap((s) =>
    s.attribution ? [s.attribution.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&')] : [],
  )
  return [...new Set(credits)].join(' · ')
}

// Only the regular Noto glyphs are bundled with local archives.
const onlineCounts = { font: ONLINE_BOLD_LABEL_FONT, weightHalo: 0 }
const localCounts = { font: ONLINE_LABEL_FONT, weightHalo: 0.4 }
const lightRing = { center: '#ffffff', text: '#0f172a' }
const darkRing = { center: '#20252e', text: '#f8fafc' }
export function countStyle(style: string | object, darkMap: boolean) {
  const glyphs = isStreetStyle(style) ? onlineCounts : localCounts
  return { ...glyphs, ring: darkMap ? darkRing : lightRing }
}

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

/** Raster styles retain a glyph source for PGMaps' own clusters and field labels. */
export function onlineStyle(base: Basemap = 'streets', dark = false) {
  const raster = rasterFor(base)
  if (!raster) return onlineStreets(dark)
  const source = (layer: typeof reference) => ({
    type: 'raster',
    tiles: [layer.tiles],
    tileSize: 256,
    maxzoom: layer.maxZoom,
    attribution: layer.attribution,
  })
  const hybrid = base === 'hybrid'
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: { base: source(raster), ...(hybrid ? { reference: source(reference) } : {}) },
    layers: [
      { id: 'base', type: 'raster', source: 'base' },
      ...(hybrid ? [{ id: 'reference', type: 'raster', source: 'reference' }] : []),
    ],
  }
}
