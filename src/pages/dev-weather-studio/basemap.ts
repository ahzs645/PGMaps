import { pictureInk } from '@/lib/theme/picture'
import type { GeoJSONSource, Map as MapLibre, RasterTileSource, StyleSpecification } from 'maplibre-gl'
import { geojsonBasemapStyle } from '@pgmaps/geo-toolkit/map/offline-basemap'
import { fetchJson } from '@/lib/fetchJson'
import { radarPlaces } from './radar-volume'
import { fraserPlaces, interiorPlaces, placeAttribution, samePlace, tampaPlaces } from './storm/places'
import { mountRegionalAtlas, REGIONAL_SOURCE } from './atlasWindow'
import geographyUrl from './context.json.gz?url'

export type BaseOptions = {
  style: 'atlas' | 'satellite' | 'streets'
  labels: boolean
  borders: boolean
  water: boolean
  grid: boolean
  terrain: boolean
  exaggeration: number
}
export const DEFAULT_BASE: BaseOptions = {
  style: 'atlas',
  labels: true,
  borders: true,
  water: true,
  grid: false,
  terrain: false,
  exaggeration: 1.6,
}
export const BOUNDARY_LAYER = 'basemap-borders'
export const FORECAST_ANCHOR = 'studio-overlay-anchor'
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
const attribution =
  'Esri, HERE, Garmin, © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors and the GIS user community'

const DARK_ATLAS = {
  water: '#0a1a2e',
  land: '#263e51',
  line: 'rgba(219,239,252,0.70)',
  river: '#97d4f3',
  region: '#e2f0ff',
  ink: pictureInk(false),
}
const LIGHT_ATLAS = {
  water: '#c3d8e6',
  land: '#f3f2ec',
  line: 'rgba(35,66,92,0.72)',
  river: '#4a8fb8',
  region: '#3f5d75',
  ink: pictureInk(true),
}

// The local style enables forecast and radar replays without tile services.
// Keep outlines and local labels above all imagery.
export function weatherStyle(light = false): StyleSpecification {
  const { water, land, line, river, region, ink } = light ? LIGHT_ATLAS : DARK_ATLAS
  const style = geojsonBasemapStyle({
    land: EMPTY,
    water,
    landColor: land,
    borderColor: line,
    borderWidth: 1.15,
    graticule: 10,
    graticuleColor: light ? 'rgba(20,54,84,0.32)' : 'rgba(226,246,255,0.38)',
  })
  style.sources['basemap-land'] = {
    type: 'geojson',
    data: EMPTY,
    attribution: '<a href="https://www.naturalearthdata.com">Natural Earth</a>',
  }
  style.sources[REGIONAL_SOURCE] = { type: 'geojson', data: EMPTY }
  style.sources['studio-lines'] = { type: 'geojson', data: EMPTY }
  style.sources['studio-places'] = { type: 'geojson', data: EMPTY, attribution: placeAttribution }
  style.sources['studio-satellite'] = {
    type: 'raster',
    tileSize: 256,
    maxzoom: 19,
    tiles: ['https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Imagery © Esri, Vantor, Earthstar Geographics, and the GIS User Community',
  }
  for (const layer of ['streets', 'local-labels']) {
    const id = layer === 'streets' ? 'Base' : 'Reference'
    style.sources['studio-' + layer] = {
      type: 'raster',
      tileSize: 256,
      maxzoom: 16,
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_' +
          (light ? 'Light' : 'Dark') +
          '_Gray_' +
          id +
          '/MapServer/tile/{z}/{y}/{x}',
      ],
      attribution,
    }
  }
  const graticule = style.layers.find((layer) => layer.id === 'basemap-graticule')!
  const borders = style.layers.find((layer) => layer.id === BOUNDARY_LAYER)!
  style.layers = style.layers.filter((layer) => layer !== graticule && layer !== borders)
  graticule.layout = { visibility: 'none' }
  const waterFilter: import('maplibre-gl').FilterSpecification = [
    'all',
    ['has', 'rank'],
    ['<=', ['get', 'rank'], ['step', ['zoom'], 5, 5, 10, 6, 12]],
  ]
  style.layers.push(
    {
      id: 'studio-land',
      source: REGIONAL_SOURCE,
      type: 'fill',
      filter: ['!', ['has', 'rank']],
      paint: { 'fill-color': land, 'fill-opacity': 0 },
    },
    {
      id: 'studio-lakes',
      source: REGIONAL_SOURCE,
      type: 'fill',
      filter: ['all', ['==', ['geometry-type'], 'Polygon'], waterFilter],
      paint: { 'fill-color': water, 'fill-opacity': 0 },
    },
    ...(['satellite', 'streets'] as const).map((key) => ({
      id: 'studio-' + key,
      source: 'studio-' + key,
      type: 'raster' as const,
      layout: { visibility: 'none' as const },
      paint: { 'raster-fade-duration': 120 },
    })),
    { id: FORECAST_ANCHOR, type: 'background', paint: { 'background-opacity': 0 } },
    borders,
    {
      id: 'studio-coast',
      source: REGIONAL_SOURCE,
      type: 'line',
      filter: ['!', ['has', 'rank']],
      paint: { 'line-color': line, 'line-width': 1.15, 'line-opacity': 0 },
    },
    {
      id: 'studio-waterways',
      source: REGIONAL_SOURCE,
      type: 'line',
      filter: waterFilter,
      paint: {
        'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.6, 8, 1.45, 11, 2.2],
        'line-color': river,
        'line-opacity': 0,
      },
    },
    {
      id: 'studio-regions',
      source: 'studio-lines',
      type: 'line',
      paint: {
        'line-color': region,
        'line-width': 0.95,
        'line-opacity': 0.48,
        'line-dasharray': [4, 2],
      },
    },
    graticule,
    {
      id: 'studio-local-labels',
      source: 'studio-local-labels',
      type: 'raster',
      minzoom: 7,
      layout: { visibility: 'none' },
    },
    {
      id: 'studio-cities',
      source: 'studio-places',
      type: 'symbol',
      filter: ['<=', ['get', 'rank'], ['step', ['zoom'], 0, 2, 1, 3, 2, 4, 3, 4.6, 4, 5, 5, 5.6, 6, 6, 8, 7, 10]],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Arial Bold', 'sans-serif'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 2, 11, 5, 13, 8, 14],
        // Preserve the worldwide hierarchy until regional labels become visible.
        'symbol-sort-key': ['step', ['zoom'], ['get', 'rank'], 5, ['coalesce', ['get', 'priority'], ['get', 'rank']]],
        'text-padding': 7,
        'text-max-width': 12,
      },
      paint: {
        'text-color': ink.text,
        'text-halo-color': ink.halo,
        'text-halo-blur': 0.7,
        'text-halo-width': 1.6,
      },
    },
  )
  return style
}

/** Recolour a mounted map, keeping its camera and every layer the studio added above the base. */
export function applyMapScheme(map: MapLibre, light: boolean) {
  const { layers, sources } = weatherStyle(light)
  for (const { id, paint } of layers)
    for (const [key, value] of Object.entries(paint ?? {}))
      if (key.endsWith('-color') && map.getLayer(id))
        map.setPaintProperty(id, key as Parameters<MapLibre['setPaintProperty']>[1], value)
  for (const id of ['studio-streets', 'studio-local-labels']) {
    const next = sources[id]
    const source = map.getSource<RasterTileSource>(id)
    if (next.type !== 'raster' || !next.tiles || !source || source.tiles?.[0] === next.tiles[0]) continue
    source.setTiles(next.tiles)
  }
}

type Geography = {
  land: GeoJSON.Feature[]
  lines: GeoJSON.Feature[]
  places: GeoJSON.Feature<GeoJSON.Point, { name: string; rank: number }>[]
}
export function loadGeography(signal: AbortSignal) {
  return fetchJson<Geography>(new URL(geographyUrl, location.href).href, signal)
}

function atlasPlaces(places: Geography['places']): GeoJSON.Feature[] {
  const local = [fraserPlaces, interiorPlaces, tampaPlaces, radarPlaces].flatMap((group) =>
    group.map((place, priority) => ({ ...place, priority, rank: 5 })),
  )
  // Keep the existing visibility threshold for a Natural Earth city while
  // replacing its location with the same point used in the 3D replay.
  const other = places.filter(({ geometry, properties }) => {
    const [longitude, latitude] = geometry.coordinates
    const point = { name: properties.name, longitude, latitude }
    const match = local.find((place) => samePlace(place, point))
    if (!match) return true
    match.rank = Math.min(match.rank, properties.rank)
    return false
  })
  const sites = local.map(
    ({ name, longitude, latitude, priority, rank }): GeoJSON.Feature<GeoJSON.Point> => ({
      type: 'Feature',
      properties: { name, rank, priority },
      geometry: { type: 'Point', coordinates: [longitude, latitude] },
    }),
  )
  return [...other, ...sites]
}

export async function addGeography(map: MapLibre, signal: AbortSignal) {
  const { land, lines, places } = await loadGeography(signal)
  if (signal.aborted) return
  function setData(id: string, features: GeoJSON.Feature[]) {
    map.getSource<GeoJSONSource>(id)?.setData({ type: 'FeatureCollection', features })
  }
  setData('basemap-land', land)
  setData('studio-lines', lines)
  setData('studio-places', atlasPlaces(places))

  mountRegionalAtlas(map, signal)
}

const TERRAIN_ID = 'studio-dem'
export function applyBaseOptions(map: MapLibre, options: BaseOptions) {
  function show(id: string, active: boolean) {
    const visibility = active ? 'visible' : 'none'
    if (map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== visibility)
      map.setLayoutProperty(id, 'visibility', visibility)
  }
  show('studio-satellite', options.style === 'satellite')
  show('studio-streets', options.style === 'streets')
  show('studio-local-labels', options.style !== 'atlas' && options.labels)
  show('studio-cities', options.labels)
  map.setLayerZoomRange('studio-cities', 0, options.style !== 'atlas' ? 7 : 24)
  show('basemap-graticule', options.grid)
  show('studio-lakes', options.style === 'atlas' && options.water)
  show('studio-waterways', options.style === 'atlas' && options.water)
  show(BOUNDARY_LAYER, options.borders)
  show('studio-coast', options.borders)
  show('studio-regions', options.borders)
  if (options.terrain) {
    if (!map.getSource(TERRAIN_ID))
      map.addSource(TERRAIN_ID, {
        type: 'raster-dem',
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: 14,
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        attribution: '<a href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</a>',
      })
    if (map.getTerrain()?.exaggeration !== options.exaggeration)
      map.setTerrain({ source: TERRAIN_ID, exaggeration: options.exaggeration })
  } else if (map.getTerrain()) map.setTerrain(null)
}
