import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl'

/**
 * The trip planner's two basemaps, light and dark, both drawn from OpenFreeMap's vector tiles: `map`, a
 * quiet road map with parks and water, and `outlined`, white or black with little but roads and names,
 * for a data layer to sit on. Data layers go under the first label (`TRIP_LABEL_ANCHOR`).
 */
export type TripBasemapId = 'map' | 'outlined'
export const TRIP_BASEMAPS: readonly { id: TripBasemapId; label: string }[] = [
  { id: 'map', label: 'Map' },
  { id: 'outlined', label: 'Outlined' },
]
export const TRIP_TILES = 'https://tiles.openfreemap.org/planet'
export const TRIP_TILE_SOURCE = 'openmaptiles'
/** The first label layer of every style here. */
export const TRIP_LABEL_ANCHOR = 'water-names'

interface Palette {
  ground: string
  park: string
  wood: string
  water: string
  shore: string
  river: string
  border: string
  road: string
  roadCasing: string
  minor: string
  label: string
  faint: string
  halo: string
  waterLabel: string
}

export const TRIP_PALETTES: Readonly<Record<TripBasemapId, Readonly<Record<'light' | 'dark', Palette>>>> = {
  map: {
    dark: {
      ground: '#3b444d',
      park: '#26372a',
      wood: '#2f3d33',
      water: '#0d1f3f',
      shore: '#0d1f3f',
      river: '#17305a',
      border: '#8b949d',
      road: '#b9bdc1',
      roadCasing: '#2b323a',
      minor: '#6c757e',
      label: '#f1f3f5',
      faint: '#c3c9cf',
      halo: '#1a1f25',
      waterLabel: '#8ea6cc',
    },
    light: {
      ground: '#f3f1ec',
      park: '#cfe3c6',
      wood: '#dce9d3',
      water: '#a9cdea',
      shore: '#8db9dc',
      river: '#93bfe0',
      border: '#8d8a84',
      road: '#8f8b85',
      roadCasing: '#ffffff',
      minor: '#c9c5be',
      label: '#26241f',
      faint: '#5f5b54',
      halo: '#ffffff',
      waterLabel: '#3f6d93',
    },
  },
  outlined: {
    dark: {
      ground: '#0b0b0c',
      park: '#0f100f',
      wood: '#0b0b0c',
      water: '#1a1b1d',
      shore: '#2e3033',
      river: '#1f2123',
      border: '#4b4e52',
      road: '#6e7276',
      roadCasing: '#0b0b0c',
      minor: '#303336',
      label: '#d9dbdd',
      faint: '#8d9195',
      halo: '#0b0b0c',
      waterLabel: '#6c7176',
    },
    light: {
      ground: '#ffffff',
      park: '#f9f9f9',
      wood: '#ffffff',
      water: '#e4e4e5',
      shore: '#d3d3d5',
      river: '#e0e0e2',
      border: '#a7a7ab',
      road: '#8b8b90',
      roadCasing: '#ffffff',
      minor: '#d9d9dc',
      label: '#18181b',
      faint: '#6b6b70',
      halo: '#ffffff',
      waterLabel: '#8a8a90',
    },
  },
}

const byZoom = (...stops: number[]): ExpressionSpecification =>
  ['interpolate', ['exponential', 1.4], ['zoom'], ...stops] as unknown as ExpressionSpecification
const name: ExpressionSpecification = ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']]
const kinds = (key: string, ...values: (string | number)[]): ExpressionSpecification =>
  ['in', ['get', key], ['literal', values]] as unknown as ExpressionSpecification

export function tripBasemap(id: TripBasemapId, theme: 'light' | 'dark'): StyleSpecification {
  const c = TRIP_PALETTES[id][theme]
  const from = { source: TRIP_TILE_SOURCE } as const
  const road = (
    layer: string,
    classes: string[],
    minzoom: number,
    width: number[],
    color: string,
  ): LayerSpecification => ({
    id: layer,
    type: 'line',
    ...from,
    'source-layer': 'transportation',
    minzoom,
    filter: ['all', kinds('class', ...classes), ['!=', ['get', 'ramp'], 1]],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': color, 'line-width': byZoom(...width) },
  })
  const places = (
    layer: string,
    classes: string[],
    minzoom: number,
    size: number[],
    options: { maxzoom?: number; faint?: boolean; bold?: boolean; caps?: boolean; dot?: boolean } = {},
  ): LayerSpecification => ({
    id: layer,
    type: 'symbol',
    ...from,
    'source-layer': 'place',
    minzoom,
    ...(options.maxzoom ? { maxzoom: options.maxzoom } : {}),
    filter: kinds('class', ...classes),
    layout: {
      'text-field': name,
      'text-font': [options.bold ? 'Noto Sans Bold' : 'Noto Sans Regular'],
      'text-size': byZoom(...size),
      'text-max-width': 8,
      'text-padding': 6,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
      ...(options.caps ? { 'text-transform': 'uppercase', 'text-letter-spacing': 0.08 } : {}),
      ...(options.dot
        ? {
            'text-variable-anchor': ['bottom', 'top', 'left', 'right'],
            'text-radial-offset': 0.35,
            'text-justify': 'auto',
          }
        : {}),
    },
    paint: {
      'text-color': options.faint ? c.faint : c.label,
      'text-halo-color': c.halo,
      'text-halo-width': 1.4,
    },
  })
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      [TRIP_TILE_SOURCE]: {
        type: 'vector',
        url: TRIP_TILES,
        attribution:
          '<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> © OpenMapTiles, data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
      },
    },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': c.ground } },
      {
        id: 'woods',
        type: 'fill',
        ...from,
        'source-layer': 'landcover',
        minzoom: 7,
        filter: kinds('class', 'wood'),
        paint: { 'fill-color': c.wood, 'fill-opacity': 0.55, 'fill-antialias': false },
      },
      {
        id: 'parks',
        type: 'fill',
        ...from,
        'source-layer': 'park',
        paint: { 'fill-color': c.park, 'fill-opacity': 0.9 },
      },
      {
        id: 'rivers',
        type: 'line',
        ...from,
        'source-layer': 'waterway',
        minzoom: 7,
        filter: kinds('class', 'river'),
        paint: { 'line-color': c.river, 'line-width': byZoom(7, 0.6, 12, 2.2) },
      },
      {
        id: 'water',
        type: 'fill',
        ...from,
        'source-layer': 'water',
        paint: { 'fill-color': c.water },
      },
      {
        id: 'shore',
        type: 'line',
        ...from,
        'source-layer': 'water',
        minzoom: 5,
        paint: { 'line-color': c.shore, 'line-width': 0.6 },
      },
      {
        id: 'regions',
        type: 'line',
        ...from,
        'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]],
        paint: { 'line-color': c.border, 'line-opacity': 0.7, 'line-width': 0.9, 'line-dasharray': [4, 3] },
      },
      {
        id: 'countries',
        type: 'line',
        ...from,
        'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
        paint: { 'line-color': c.border, 'line-width': 1.3, 'line-dasharray': [5, 2] },
      },
      road('streets', ['minor', 'service', 'track'], 12, [12, 0.4, 16, 5], c.minor),
      road('local-roads', ['tertiary', 'secondary'], 8.5, [8, 0.5, 12, 1.4, 16, 8], c.minor),
      road('main-roads-under', ['primary', 'trunk', 'motorway'], 7, [7, 2.2, 12, 5, 16, 14], c.roadCasing),
      road('main-roads', ['primary', 'trunk', 'motorway'], 4, [4, 0.5, 7, 1.1, 12, 3, 16, 10], c.road),
      {
        id: 'ferries',
        type: 'line',
        ...from,
        'source-layer': 'transportation',
        minzoom: 7,
        filter: ['==', ['get', 'class'], 'ferry'],
        paint: { 'line-color': c.waterLabel, 'line-width': 1, 'line-dasharray': [3, 3] },
      },
      {
        id: TRIP_LABEL_ANCHOR,
        type: 'symbol',
        ...from,
        'source-layer': 'water_name',
        minzoom: 7,
        layout: {
          'text-field': name,
          'text-font': ['Noto Sans Italic'],
          'text-size': byZoom(7, 10, 12, 13),
          'text-max-width': 7,
        },
        paint: { 'text-color': c.waterLabel, 'text-halo-color': c.halo, 'text-halo-width': 0.6 },
      },
      {
        id: 'road-numbers',
        type: 'symbol',
        ...from,
        'source-layer': 'transportation_name',
        minzoom: 6.5,
        filter: [
          'all',
          kinds('class', 'motorway', 'trunk', 'primary'),
          ['has', 'ref'],
          ['<=', ['get', 'ref_length'], 6],
        ],
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': 420,
          'text-field': ['get', 'ref'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 9.5,
          'text-rotation-alignment': 'viewport',
          'text-pitch-alignment': 'viewport',
          'text-padding': 12,
        },
        paint: { 'text-color': c.faint, 'text-halo-color': c.halo, 'text-halo-width': 2.2 },
      },
      places('villages', ['village', 'hamlet', 'suburb'], 9.5, [9, 10, 14, 13], { faint: true }),
      places('regions-names', ['state', 'province'], 3, [3, 10, 7, 14], { faint: true, caps: true, maxzoom: 7.5 }),
      places('towns', ['town'], 6, [6, 10.5, 12, 15], { dot: true }),
      places('cities', ['city'], 4, [4, 10.5, 7, 13.5, 12, 19], { bold: false, dot: true }),
      places('country-names', ['country'], 1, [2, 11, 6, 17], { bold: true, maxzoom: 6 }),
    ],
  }
}
