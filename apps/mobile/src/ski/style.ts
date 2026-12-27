import type { LayerSpecification, StyleSpecification } from '@maplibre/maplibre-react-native'
import { localTerrainSource } from '@/lib/offlinePacks/style'
import { frameOnTerrain, type FramingView, type GroundPoint } from '@/lib/geo/terrainFraming'
import { onlineElevation } from '../maps/fieldSurface'
import { ONLINE_BOLD_LABEL_FONT, ONLINE_LABEL_FONT } from '@/lib/fieldNotes/streetStyle'
import {
  areaFeatures,
  boundaryFeature,
  boundarySigns,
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
  type SkiHill,
} from '@/pages/dev-ski-hills/skiHill'
import {
  AREA_NAME_SIZE,
  ARROW_OPACITY,
  ARROW_SIZE,
  BADGE_SIZE,
  BOUNDARY_DASHES,
  BOUNDARY_WIDTH,
  CASE_WIDTH,
  CLOSED_DASHES,
  CLOSED_WIDTH,
  groundWidth,
  LIFT_BAR_SIZE,
  LIFT_CASE_WIDTH,
  LIFT_WIDTH,
  NAME_SIZE,
  OPEN_WIDTH,
  SIGN_SIZE,
  signOpacity,
  sizeFrom,
  SLOW_WIDTH,
  STATION_SIZE,
} from '@/pages/dev-ski-hills/trailPaint'
import { WINTER, type WinterPalette } from '@/pages/dev-ski-hills/winterStyle'
import type { BoundarySign } from '@/pages/dev-ski-hills/skiDestinations'
import hartForest from '../../../../vendor/hart-ski-hill/public/hills/hart-highlands/forest.geojson?raw'
import hartRoads from '../../../../vendor/hart-ski-hill/public/hills/hart-highlands/roads.geojson?raw'
import hartBuildings from '../../../../vendor/hart-ski-hill/public/hills/hart-highlands/buildings.geojson?raw'
import revForest from '../../../../vendor/hart-ski-hill/public/hills/revelstoke/forest.geojson?raw'
import revRoads from '../../../../vendor/hart-ski-hill/public/hills/revelstoke/roads.geojson?raw'
import revBuildings from '../../../../vendor/hart-ski-hill/public/hills/revelstoke/buildings.geojson?raw'
import trollForest from '../../../../vendor/hart-ski-hill/public/hills/troll/forest.geojson?raw'
import trollRoads from '../../../../vendor/hart-ski-hill/public/hills/troll/roads.geojson?raw'
import trollBuildings from '../../../../vendor/hart-ski-hill/public/hills/troll/buildings.geojson?raw'
import { trails } from './trails'
import type { SkiId } from './catalogue'

/** Dark enough to read on the areas' own fill. */
const AREA_NAME_COLOR = '#4b3596'

const surroundings = {
  troll: [trollForest, trollRoads, trollBuildings],
  hart: [hartForest, hartRoads, hartBuildings],
  revelstoke: [revForest, revRoads, revBuildings],
}

export function trailMap(id: SkiId) {
  const { data, items, destination, report } = trails(id)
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
          label: kind === 'run' ? props?.label : kind === 'lift' || kind === 'area' ? props?.name : undefined,
          named: props?.named,
          slow: props?.slow,
          boards: props?.boards,
          rating: props?.rating,
          width: props?.width,
          closed: props?.closed,
          rank: props?.rank,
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
  add('run', runFeatures(data, report, titles).features, true)
  add('lift', liftFeatures(data, titles).features, true)
  add('station', stationFeatures(data).features, true)
  add('sign', boundarySigns(data).features)
  const shapes: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features }
  return { data, items, destination, report, shapes }
}

export const ONLINE_GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf'
// Keep the base style, its lettering and every trail local. Only the country round the hill is online.
export const winterPaper = (palette: WinterPalette = WINTER, glyphs = ONLINE_GLYPHS): StyleSpecification => ({
  version: 8,
  glyphs,
  sources: {},
  layers: [snowLayer(palette)],
})
/**
 * The base style's own ground. Mounted as a `Layer` too, it recolours that layer in place: a new base
 * style would drop the raised terrain and its trees, and a second background would hide the trails.
 */
export const snowLayer = (palette: WinterPalette): LayerSpecification => ({
  id: 'snow',
  type: 'background',
  paint: { 'background-color': palette.snow },
})
export const skiDem = onlineElevation('ski-dem')

export function skiElevation(uri: string) {
  const { url, encoding, tileSize, attribution } = localTerrainSource(uri, '© NRCan')
  return { id: skiDem.id, url, encoding, tileSize, attribution }
}

export function skiRelief(shading: number, visible = true, palette: WinterPalette = WINTER): LayerSpecification {
  return {
    id: 'ski-hillshade',
    type: 'hillshade',
    source: skiDem.id,
    layout: { visibility: visible ? 'visible' : 'none' },
    paint: {
      'hillshade-exaggeration': shading,
      'hillshade-shadow-color': palette.shadow,
      'hillshade-highlight-color': palette.highlight,
      'hillshade-accent-color': palette.steep,
    },
  }
}

const kind = (name: string): ['==', ['get', string], string] => ['==', ['get', 'kind'], name]
const source = 'ski-trails'
const isOpen: ['!=', ['get', string], boolean] = ['!=', ['get', 'closed'], true]
const isClosed: ['==', ['get', string], boolean] = ['==', ['get', 'closed'], true]
const round = { 'line-cap': 'round', 'line-join': 'round' } as const
const ratingColour = ['get', 'color'] as ['get', string]
/** Pictures and names that face the reader however the map is turned or tilted. */
const facing = { 'icon-rotation-alignment': 'viewport', 'icon-pitch-alignment': 'viewport' } as const
const along = { 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map' } as const
const always = { 'icon-allow-overlap': true, 'icon-ignore-placement': true } as const

/**
 * The website's trail map (`SkiMapLayers.tsx`) from the same widths, sizes, signs and colours. It is written out here
 * because a native filter cannot ask the zoom and React Native has no feature state. A size of nothing below its zoom
 * takes the place of a `minzoom`, which on a tilted map would leave the names off its coarser far side.
 */
export function winterLayers(
  hill: SkiHill,
  selected?: string,
  names = true,
  palette: WinterPalette = WINTER,
  sign: BoundarySign = 'plain',
): LayerSpecification[] {
  const latitude = hill.boundary[0][1]
  const shown = { visibility: names ? 'visible' : 'none' } as const
  const lettering = { 'text-halo-color': palette.groomed, 'text-halo-width': 2 }
  return [
    { id: 'ski-woods', source, type: 'fill', filter: kind('forest'), paint: { 'fill-color': palette.forest } },
    {
      id: 'ski-road',
      source,
      type: 'line',
      filter: kind('road'),
      paint: { 'line-width': 2, 'line-color': palette.road },
    },
    {
      id: 'ski-building',
      source,
      type: 'fill',
      filter: kind('house'),
      paint: { 'fill-color': palette.building, 'fill-outline-color': palette.buildingEdge },
    },
    {
      id: 'ski-area',
      source,
      type: 'fill',
      filter: kind('area'),
      paint: { 'fill-color': ratingColour, 'fill-opacity': AREA_OPACITY },
    },
    {
      id: 'ski-area-line',
      source,
      type: 'line',
      filter: kind('area'),
      layout: round,
      paint: { 'line-color': ratingColour, 'line-width': 1.2, 'line-opacity': 0.7 },
    },
    {
      id: 'ski-groomed-edge',
      source,
      type: 'line',
      filter: ['all', kind('run'), ['>', ['get', 'width'], 0]],
      layout: round,
      paint: { 'line-color': palette.groomedEdge, 'line-width': groundWidth(latitude, 1.6), 'line-opacity': 0.8 },
    },
    {
      id: 'ski-groomed',
      source,
      type: 'line',
      filter: ['all', kind('run'), ['>', ['get', 'width'], 0]],
      layout: round,
      paint: { 'line-color': palette.groomed, 'line-width': groundWidth(latitude, 0) },
    },
    {
      id: 'ski-slow',
      source,
      type: 'line',
      filter: ['==', ['get', 'slow'], true],
      layout: round,
      paint: { 'line-color': SLOW_COLOR, 'line-width': SLOW_WIDTH, 'line-opacity': SLOW_OPACITY },
    },
    {
      id: 'ski-boundary',
      source,
      type: 'line',
      filter: kind('boundary'),
      layout: { 'line-join': 'round' },
      paint: { 'line-color': BOUNDARY_COLOR, 'line-width': BOUNDARY_WIDTH, 'line-dasharray': BOUNDARY_DASHES },
    },
    {
      id: 'ski-selection',
      source,
      type: 'line',
      // Stations share their lift's id but a point is invalid in a native line layer.
      filter: ['all', ['!=', ['get', 'kind'], 'station'], ['==', ['get', 'id'], selected ?? '']],
      layout: round,
      paint: { 'line-color': ROUTE_COLOR, 'line-width': 12, 'line-opacity': 0.6 },
    },
    {
      id: 'ski-run-case',
      source,
      type: 'line',
      filter: kind('run'),
      layout: round,
      paint: { 'line-color': palette.groomed, 'line-width': CASE_WIDTH, 'line-opacity': 0.9 },
    },
    {
      id: 'ski-run',
      source,
      type: 'line',
      filter: ['all', kind('run'), isOpen],
      layout: round,
      paint: { 'line-color': ratingColour, 'line-width': OPEN_WIDTH },
    },
    {
      id: 'ski-run-closed',
      source,
      type: 'line',
      filter: isClosed,
      layout: { 'line-join': 'round' },
      paint: { 'line-color': ratingColour, 'line-width': CLOSED_WIDTH, 'line-dasharray': CLOSED_DASHES },
    },
    {
      id: 'ski-lift-case',
      source,
      type: 'line',
      filter: kind('lift'),
      layout: round,
      paint: { 'line-color': '#ffffff', 'line-width': LIFT_CASE_WIDTH },
    },
    {
      id: 'ski-lift',
      source,
      type: 'line',
      filter: kind('lift'),
      layout: round,
      paint: { 'line-color': LIFT_COLOR, 'line-width': LIFT_WIDTH },
    },
    {
      id: 'ski-run-arrow',
      source,
      type: 'symbol',
      filter: ['all', kind('run'), isOpen],
      minzoom: 14,
      layout: {
        ...along,
        ...always,
        'symbol-placement': 'line',
        'symbol-spacing': 60,
        'icon-image': 'ski-arrow',
        'icon-size': ARROW_SIZE,
      },
      paint: { 'icon-opacity': ARROW_OPACITY },
    },
    {
      id: 'ski-lift-bar',
      source,
      type: 'symbol',
      filter: kind('lift'),
      layout: {
        ...along,
        ...always,
        'symbol-placement': 'line',
        'symbol-spacing': 26,
        'icon-image': 'ski-lift-bar',
        'icon-size': LIFT_BAR_SIZE,
      },
    },
    {
      id: 'ski-station',
      source,
      type: 'symbol',
      filter: kind('station'),
      layout: {
        ...facing,
        ...always,
        'icon-image': ['case', ['==', ['get', 'boards'], true], 'ski-station-on', 'ski-station-off'],
        'icon-size': STATION_SIZE,
      },
    },
    {
      // The lowest of the names and signs, so a sign gives way to any name or badge.
      id: 'ski-boundary-sign',
      source,
      type: 'symbol',
      filter: kind('sign'),
      layout: {
        ...facing,
        'icon-image': 'ski-boundary-' + sign,
        'icon-size': SIGN_SIZE,
        'symbol-sort-key': ['get', 'rank'],
      },
      paint: { 'icon-opacity': signOpacity(hill, 2.5) },
    },
    {
      id: 'ski-area-name',
      source,
      type: 'symbol',
      filter: kind('area'),
      minzoom: 13.5,
      layout: {
        ...shown,
        'text-field': ['get', 'label'],
        'text-font': ONLINE_LABEL_FONT,
        'text-size': AREA_NAME_SIZE,
        'text-max-width': 7,
      },
      paint: { ...lettering, 'text-color': AREA_NAME_COLOR, 'text-halo-width': 1.6 },
    },
    {
      id: 'ski-run-badge',
      source,
      type: 'symbol',
      filter: ['all', kind('run'), isOpen],
      layout: {
        ...facing,
        'symbol-placement': 'line-center',
        'icon-image': ['concat', 'ski-', ['get', 'rating']],
        'icon-size': sizeFrom(LABEL_ZOOM, 0.9),
        'icon-padding': [1, 1, 1, 1] as unknown as number,
      },
    },
    {
      // A closed run is marked on the whole hill too, as many as there is room for.
      id: 'ski-closed-badge',
      source,
      type: 'symbol',
      filter: isClosed,
      layout: {
        ...facing,
        'symbol-placement': 'line-center',
        'icon-image': ['concat', 'ski-closed-', ['get', 'rating']],
        'icon-size': BADGE_SIZE,
        'icon-padding': [1, 1, 1, 1] as unknown as number,
      },
    },
    // Keep generated numbers for the closer view.
    ...[true, false].map(
      (named): LayerSpecification => ({
        id: named ? 'ski-names' : 'ski-numbers',
        source,
        type: 'symbol',
        filter: ['all', kind('run'), ['==', ['get', 'named'], named]],
        layout: {
          ...shown,
          'symbol-placement': 'line-center',
          'text-field': ['get', 'label'],
          'text-font': ONLINE_BOLD_LABEL_FONT,
          'text-size': sizeFrom(named ? LABEL_ZOOM : NUMBER_ZOOM, 12),
          // Level, under the badge at the middle of the run: set along the line and clear of the badge, the letters
          // of a name on a bend run into each other.
          'text-rotation-alignment': 'viewport',
          'text-pitch-alignment': 'viewport',
          'text-anchor': 'top',
          'text-offset': [0, 0.8],
          'text-max-width': 9,
          'text-padding': 1,
        },
        paint: { ...lettering, 'text-color': ratingColour },
      }),
    ),
    ...[true, false].map(
      (named): LayerSpecification => ({
        id: named ? 'ski-lift-names' : 'ski-lift-numbers',
        source,
        type: 'symbol',
        filter: ['all', kind('lift'), ['==', ['get', 'named'], named]],
        layout: {
          ...shown,
          'symbol-placement': 'line-center',
          'text-field': ['get', 'label'],
          'text-font': ONLINE_BOLD_LABEL_FONT,
          // A lift's name shows on the whole hill.
          'text-size': named ? NAME_SIZE : sizeFrom(NUMBER_ZOOM, 12),
          'text-max-angle': 80,
          'text-pitch-alignment': 'viewport',
        },
        paint: { 'text-color': '#ffffff', 'text-halo-color': LIFT_COLOR, 'text-halo-width': 2.4 },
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
