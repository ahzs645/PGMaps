/**
 * The MapLibre layers that draw a pack's terrain from its local files. Hillshade and elevation bands
 * are MapLibre Native's own `hillshade` and `color-relief` layers over the kept Terrarium tiles;
 * slope and aspect are the raster tiles derived at download time. Spike on MapLibre React Native
 * 11.5.2 (MapLibre Native iOS 6.31): all four draw from `pmtiles://file://…` (`docs/offline-packs.md`).
 * A pack that also holds baked hillshade draws it as a raster at the zooms it covers, with the native
 * hillshade only below them: MapLibre Native's own hillshade shows tile seams once DEM tiles load
 * fast (`docs/offline-packs.md`, Known issues). A pack without it (every pack written before) keeps
 * the native layer at every zoom.
 *
 * Pure: no DOM, React Native or network access.
 */
import { elevationReliefColour, type TerrainView } from './terrain'

export interface PackTerrainFiles {
  /** `file://` URIs of the pack's archives. */
  elevation?: string
  slope?: string
  aspect?: string
  /** Baked hillshade, when the pack holds it. */
  hillshade?: string
  /** The elevation range the bands are spread across. */
  range?: [number, number]
  /** Zooms the derived archives hold, so the layers hide where they have no tiles. */
  derivedMinZoom?: number
  derivedMaxZoom?: number
}

type Layer = Record<string, unknown> & { id: string }
type Style = { sources: Record<string, unknown>; layers: Layer[] } & Record<string, unknown>

export const PACK_TERRAIN_ATTRIBUTION = 'Terrain Tiles (AWS Open Data)'

export function localTerrainSource(uri: string, attribution: string) {
  return {
    type: 'raster-dem' as const,
    url: 'pmtiles://' + uri,
    encoding: 'terrarium' as const,
    tileSize: 256,
    attribution,
  }
}

/** Sources and layers for the chosen view; nothing for an overlay the pack does not hold. */
export function packTerrainLayers(files: PackTerrainFiles, view: TerrainView, dark = false) {
  const sources: Record<string, unknown> = {}
  const layers: Layer[] = []
  if (files.elevation) {
    sources['pack-dem'] = localTerrainSource(files.elevation, PACK_TERRAIN_ATTRIBUTION)
    if (view.overlay === 'elevation')
      layers.push({
        id: 'pack-elevation',
        type: 'color-relief',
        source: 'pack-dem',
        paint: {
          'color-relief-opacity': 0.55,
          'color-relief-color': elevationReliefColour(files.range ?? [500, 2000]),
        },
      })
    if (view.hillshade)
      layers.push({
        id: 'pack-hillshade',
        type: 'hillshade',
        source: 'pack-dem',
        // Below the baked tiles' first zoom when the pack holds them.
        ...(files.hillshade ? { maxzoom: files.derivedMinZoom ?? 10 } : {}),
        paint: {
          'hillshade-exaggeration': 0.45,
          'hillshade-shadow-color': dark ? '#000000' : '#3d4550',
          'hillshade-highlight-color': dark ? '#5b6670' : '#ffffff',
        },
      })
  }
  if (files.hillshade && view.hillshade) {
    sources['pack-baked-hillshade'] = {
      type: 'raster',
      url: 'pmtiles://' + files.hillshade,
      tileSize: 256,
      attribution: PACK_TERRAIN_ATTRIBUTION,
    }
    layers.push({
      id: 'pack-baked-hillshade',
      type: 'raster',
      source: 'pack-baked-hillshade',
      minzoom: files.derivedMinZoom ?? 10,
      // The tiles hold light shadows and white highlights; a dark map dims the highlights.
      paint: dark ? { 'raster-brightness-max': 0.4 } : {},
    })
  }
  for (const kind of ['slope', 'aspect'] as const) {
    const uri = files[kind]
    if (!uri || view.overlay !== kind) continue
    sources['pack-' + kind] = {
      type: 'raster',
      url: 'pmtiles://' + uri,
      tileSize: 256,
      attribution: PACK_TERRAIN_ATTRIBUTION,
    }
    layers.push({
      id: 'pack-' + kind,
      type: 'raster',
      source: 'pack-' + kind,
      // A derived tile is drawn from the elevation tile at its own zoom: below the first one there is nothing to show.
      minzoom: files.derivedMinZoom ?? 10,
      paint: { 'raster-opacity': 0.7, 'raster-resampling': 'nearest' },
    })
  }
  return { sources, layers }
}

/**
 * The style with the terrain placed over the land cover and under water, roads and labels (or
 * straight over the background when the style has no street layers).
 */
export function withPackTerrain<T extends Style>(
  style: T,
  files: PackTerrainFiles,
  view: TerrainView,
  dark = false,
): T {
  const { sources, layers } = packTerrainLayers(files, view, dark)
  if (!layers.length) return style
  const firstAbove = style.layers.findIndex((l) => l.id === 'area-water' || l.type === 'line' || l.type === 'symbol')
  const at = firstAbove < 0 ? style.layers.length : firstAbove
  return {
    ...style,
    sources: { ...style.sources, ...sources },
    layers: [...style.layers.slice(0, at), ...layers, ...style.layers.slice(at)],
  }
}
