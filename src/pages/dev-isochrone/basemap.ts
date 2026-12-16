import type { StyleSpecification } from 'maplibre-gl'
import { assetBase, type CityConfig } from '../dev-flatten/cities'

// The routing graph and terrain are local. CARTO adds context, including
// water, parks, buildings and labels, without participating in route costs.
export function eveningStyle(city: CityConfig): StyleSpecification {
  const {
    bounds: [[south, west], [north, east]],
    url,
  } = city.data.hillshade
  const source = 'carto'
  return {
    version: 8,
    glyphs: 'https://tiles.basemaps.cartocdn.com/fonts/{fontstack}/{range}.pbf',
    sources: {
      carto: { type: 'vector', url: 'https://tiles.basemaps.cartocdn.com/vector/carto.streets/v1/tiles.json' },
      terrain: {
        type: 'image',
        url: assetBase(city.id) + url.split('/').pop(),
        coordinates: [
          [west, north],
          [east, north],
          [east, south],
          [west, south],
        ],
      },
    },
    layers: [
      { id: 'evening', type: 'background', paint: { 'background-color': '#202937' } },
      { id: 'parks', type: 'fill', source, 'source-layer': 'park', paint: { 'fill-color': '#142f31' } },
      {
        id: 'woods',
        type: 'fill',
        source,
        'source-layer': 'landcover',
        paint: { 'fill-color': '#163b34', 'fill-opacity': 0.58 },
      },
      {
        id: 'relief',
        type: 'raster',
        source: 'terrain',
        paint: { 'raster-opacity': 0.075, 'raster-fade-duration': 0 },
      },
      { id: 'water', type: 'fill', source, 'source-layer': 'water', paint: { 'fill-color': '#101f32' } },
      {
        id: 'shore',
        type: 'line',
        source,
        'source-layer': 'water',
        paint: { 'line-color': '#46617a', 'line-opacity': 0.5, 'line-width': 1.5 },
      },
      {
        id: 'streets',
        type: 'line',
        source,
        'source-layer': 'transportation',
        paint: {
          'line-color': '#536076',
          'line-opacity': 0.42,
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.6, 14, 2.8, 17, 8],
        },
      },
      {
        id: 'buildings',
        type: 'fill-extrusion',
        source,
        'source-layer': 'building',
        minzoom: 13,
        paint: {
          'fill-extrusion-color': '#333e50',
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 9],
          'fill-extrusion-opacity': 0.75,
        },
      },
      {
        id: 'street-names',
        type: 'symbol',
        source,
        'source-layer': 'transportation_name',
        minzoom: 14,
        layout: {
          'symbol-placement': 'line',
          'text-field': ['get', 'name'],
          'text-font': ['Open Sans Regular'],
          'text-size': 11,
          'symbol-spacing': 400,
        },
        paint: { 'text-color': '#dce1eb', 'text-halo-color': '#172332', 'text-halo-width': 1.5, 'text-opacity': 0.8 },
      },
      {
        id: 'districts',
        type: 'symbol',
        source,
        'source-layer': 'place',
        filter: ['in', 'class', 'neighbourhood', 'suburb', 'borough'],
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Open Sans Regular'],
          'text-transform': 'uppercase',
          'text-letter-spacing': 0.16,
          'text-size': 12,
        },
        paint: { 'text-color': '#d0dce7', 'text-opacity': 0.8, 'text-halo-color': '#162438', 'text-halo-width': 1.5 },
      },
    ],
  }
}
