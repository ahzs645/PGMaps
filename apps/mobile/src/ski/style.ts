import type { LayerSpecification, StyleSpecification } from '@maplibre/maplibre-react-native'
import { frameOnTerrain, type FramingView, type GroundPoint } from '@/lib/geo/terrainFraming'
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
  AREA_COLORS,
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
        properties: { kind, color, id: selectable ? props?.id : undefined },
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

// The hill is a complete local source. No glyphs, sprites, tile hosts or camera-dependent reads.
export const winterPaper: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'snow', type: 'background', paint: { 'background-color': WINTER.snow } }],
}
const kind = (name: string): ['==', ['get', string], string] => ['==', ['get', 'kind'], name]
const source = 'ski-trails'
export function winterLayers(selected?: string): LayerSpecification[] {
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
      paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.24 },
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
      id: 'ski-selection',
      source,
      type: 'line',
      filter: ['==', ['get', 'id'], selected ?? ''],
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
        'circle-color': LIFT_COLOR,
        'circle-stroke-color': WINTER.snow,
        'circle-stroke-width': 1,
      },
    },
  ]
}

export function trailCamera(points: readonly GroundPoint[], view: Pick<FramingView, 'width' | 'height' | 'insets'>) {
  return frameOnTerrain(points, { bearing: 0, pitch: 0 }, { ...view, minZoom: 5, maxZoom: 19, exaggeration: 0 })
}
