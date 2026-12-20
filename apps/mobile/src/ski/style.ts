import type { LayerSpecification, StyleSpecification } from '@maplibre/maplibre-react-native'
import { localTerrainSource } from '@/lib/offlinePacks/style'
import { frameOnTerrain, type FramingView, type GroundPoint } from '@/lib/geo/terrainFraming'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import { ONLINE_LABEL_FONT } from '@/lib/fieldNotes/streetStyle'
import {
  areaFeatures,
  boundaryFeature,
  liftFeatures,
  runFeatures,
  stationFeatures,
  ratingColor,
  BOUNDARY_COLOR,
  LIFT_COLOR,
  ROUTE_COLOR,
  SLOW_COLOR,
  AREA_COLORS,
  AREA_OPACITY,
  LABEL_ZOOM,
  NUMBER_ZOOM,
  SLOW_OPACITY,
} from '@/pages/dev-ski-hills/skiHill'
import { WINTER } from '@/pages/dev-ski-hills/winterStyle'
import hartForest from '../../../../vendor/hart-ski-hill/public/hills/hart-highlands/forest.geojson?raw'
import hartRoads from '../../../../vendor/hart-ski-hill/public/hills/hart-highlands/roads.geojson?raw'
import hartBuildings from '../../../../vendor/hart-ski-hill/public/hills/hart-highlands/buildings.geojson?raw'
import revForest from '../../../../vendor/hart-ski-hill/public/hills/revelstoke/forest.geojson?raw'
import revRoads from '../../../../vendor/hart-ski-hill/public/hills/revelstoke/roads.geojson?raw'
import revBuildings from '../../../../vendor/hart-ski-hill/public/hills/revelstoke/buildings.geojson?raw'
import { trails } from './trails'
import type { SkiId } from './catalogue'

const surroundings = {
  hart: [hartForest, hartRoads, hartBuildings],
  revelstoke: [revForest, revRoads, revBuildings],
}

export function trailMap(id: SkiId) {
  const { data, items, destination } = trails(id)
  const titles = new Map(items.map((item) => [item.id, item.title]))
  const features: GeoJSON.Feature[] = []
  function add(kind: string, list: GeoJSON.Feature[], selectable = false) {
    for (const feature of list) {
      const props = feature.properties
      const color =
        kind === 'area'
          ? AREA_COLORS[props?.kind as keyof typeof AREA_COLORS]
          : kind === 'run'
            ? ratingColor(props?.rating)
            : undefined
      features.push({
        type: 'Feature',
        geometry: feature.geometry,
        properties: {
          kind,
          color,
          id: selectable ? props?.id : undefined,
          label: kind === 'run' ? props?.label : kind === 'lift' ? props?.name : undefined,
          named: props?.named,
          slow: props?.slow,
          boards: props?.boards,
        },
      })
    }
  }
  const [woods, roads, houses] = surroundings[id]
  add('forest', JSON.parse(woods).features)
  add('road', JSON.parse(roads).features)
  add('house', JSON.parse(houses).features)
  add('area', areaFeatures(data).features, true)
  add('boundary', [boundaryFeature(data)])
  add('run', runFeatures(data, null, titles).features, true)
  add('lift', liftFeatures(data, titles).features, true)
  add('station', stationFeatures(data).features, true)
  const shapes: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features }
  return { data, items, destination, shapes }
}

// Keep the base style and every trail local. Only lettering and fallback relief use online resources.
export const winterPaper: StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'snow', type: 'background', paint: { 'background-color': WINTER.snow } }],
}
export const skiDem = {
  id: 'ski-dem',
  tiles: MAPTERHORN_DEM.tiles,
  encoding: MAPTERHORN_DEM.encoding,
  tileSize: MAPTERHORN_DEM.tileSize,
  maxzoom: MAPTERHORN_DEM.maxZoom,
  attribution: MAPTERHORN_DEM.attribution,
}

export function skiElevation(uri: string) {
  const { url, encoding, tileSize, attribution } = localTerrainSource(uri, '© NRCan')
  return { id: skiDem.id, url, encoding, tileSize, attribution }
}

export function skiRelief(shading: number, visible = true): LayerSpecification {
  return {
    id: 'ski-hillshade',
    type: 'hillshade',
    source: skiDem.id,
    layout: { visibility: visible ? 'visible' : 'none' },
    paint: {
      'hillshade-exaggeration': shading,
      'hillshade-shadow-color': WINTER.shadow,
      'hillshade-highlight-color': WINTER.highlight,
      'hillshade-accent-color': WINTER.steep,
    },
  }
}

const kind = (name: string): ['==', ['get', string], string] => ['==', ['get', 'kind'], name]
const source = 'ski-trails'
export function winterLayers(selected?: string, names = true): LayerSpecification[] {
  return [
    { id: 'ski-woods', source, type: 'fill', filter: kind('forest'), paint: { 'fill-color': WINTER.forest } },
    {
      id: 'ski-road',
      source,
      type: 'line',
      filter: kind('road'),
      paint: { 'line-width': 2, 'line-color': WINTER.road },
    },
    {
      id: 'ski-building',
      source,
      type: 'fill',
      filter: kind('house'),
      paint: { 'fill-color': WINTER.building, 'fill-outline-color': WINTER.buildingEdge },
    },
    {
      id: 'ski-area',
      source,
      type: 'fill',
      filter: kind('area'),
      paint: { 'fill-color': ['get', 'color'], 'fill-opacity': AREA_OPACITY },
    },
    {
      id: 'ski-boundary',
      source,
      type: 'line',
      filter: kind('boundary'),
      paint: { 'line-color': BOUNDARY_COLOR, 'line-width': 2, 'line-dasharray': [4, 3] },
    },
    {
      id: 'ski-groomed',
      source,
      type: 'line',
      filter: kind('run'),
      paint: { 'line-color': WINTER.groomed, 'line-width': 6 },
    },
    {
      id: 'ski-slow',
      source,
      type: 'line',
      filter: ['==', ['get', 'slow'], true],
      paint: { 'line-color': SLOW_COLOR, 'line-width': 10, 'line-opacity': SLOW_OPACITY },
    },
    {
      id: 'ski-selection',
      source,
      type: 'line',
      // Stations share their lift's id but a point is invalid in a native line layer.
      filter: ['all', ['!=', ['get', 'kind'], 'station'], ['==', ['get', 'id'], selected ?? '']],
      paint: { 'line-color': ROUTE_COLOR, 'line-width': 10, 'line-opacity': 0.6 },
    },
    {
      id: 'ski-run',
      source,
      type: 'line',
      filter: kind('run'),
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 3 },
    },
    {
      id: 'ski-lift',
      source,
      type: 'line',
      filter: kind('lift'),
      paint: { 'line-color': LIFT_COLOR, 'line-width': 2, 'line-dasharray': [3, 1] },
    },
    {
      id: 'ski-station',
      source,
      type: 'circle',
      filter: kind('station'),
      paint: {
        'circle-radius': 4,
        'circle-color': ['case', ['==', ['get', 'boards'], true], LIFT_COLOR, WINTER.snow],
        'circle-stroke-color': LIFT_COLOR,
        'circle-stroke-width': 1.5,
      },
    },
    // As on the web, keep generated numbers for the closer view. Native layer filters
    // cannot query the zoom, so each set of names has its own minimum zoom.
    ...[true, false].map(
      (named): LayerSpecification => ({
        id: named ? 'ski-names' : 'ski-numbers',
        source,
        type: 'symbol',
        filter: ['==', ['get', 'named'], named],
        minzoom: named ? LABEL_ZOOM : NUMBER_ZOOM,
        layout: {
          visibility: names ? 'visible' : 'none',
          'symbol-placement': 'line-center',
          'text-field': ['get', 'label'],
          'text-font': ONLINE_LABEL_FONT,
          'text-size': 12,
          'text-max-angle': 38,
        },
        paint: {
          'text-color': ['case', kind('lift'), LIFT_COLOR, ['get', 'color']],
          'text-halo-color': WINTER.groomed,
          'text-halo-width': 2,
        },
      }),
    ),
  ]
}

export function trailCamera(
  points: readonly GroundPoint[],
  view: Pick<FramingView, 'width' | 'height' | 'insets'>,
  terrain?: { bearing: number | null; pitch: number; exaggeration: number },
) {
  return frameOnTerrain(
    points,
    { bearing: terrain?.bearing ?? 0, pitch: terrain?.pitch ?? 0 },
    { ...view, minZoom: 5, maxZoom: 19, exaggeration: terrain?.exaggeration ?? 0 },
  )
}
