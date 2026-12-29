import type { StyleSpecification } from 'maplibre-gl'
import { border, mapColours, shadedRelief } from './chart'
import { west, east, south, north, type Elevations } from './relief'
import { stops } from './core/trip'
import { legs } from './core/route'
import { addRoadContext, osmCredit } from './matching/roads'

const pointData: GeoJSON.FeatureCollection<GeoJSON.Point> = {
  type: 'FeatureCollection',
  features: stops.map((stop, index) => ({
    type: 'Feature',
    id: index,
    properties: { kind: stop.kind, index },
    geometry: { type: 'Point', coordinates: stop.point },
  })),
}
const trails: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
  type: 'FeatureCollection',
  features: legs.flatMap((leg, i) =>
    leg.metres < 1
      ? []
      : [
          {
            type: 'Feature',
            id: i,
            properties: { index: i, transfer: leg.transfer },
            geometry: { type: 'LineString', coordinates: leg.points },
          },
        ],
  ),
}
const limit: GeoJSON.LineString = { type: 'LineString', coordinates: border }
const lineLayout = { 'line-cap': 'round', 'line-join': 'round' } as const
// Reuse the encoded map even across first-render retries while the
// linked video is publishing new positions.
const images = new WeakMap<Elevations, string>()
export function routeStyle(grid: Elevations | null) {
  const style: StyleSpecification = {
    version: 8,
    sources: {
      route: { type: 'geojson', data: trails, attribution: osmCredit },
      markers: { type: 'geojson', data: pointData },
      border: { type: 'geojson', data: limit },
      active: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    layers: [{ type: 'background', id: 'night', paint: { 'background-color': '#192e31' } }],
  }
  if (grid) {
    let url = images.get(grid)
    if (!url) {
      url = shadedRelief(grid).toDataURL('image/jpeg', 0.92)
      images.set(grid, url)
    }
    style.sources.relief = {
      type: 'image',
      url,
      coordinates: [
        [west, north],
        [east, north],
        [east, south],
        [west, south],
      ],
    }
    style.layers.push({ id: 'terrain', type: 'raster', source: 'relief', paint: { 'raster-fade-duration': 0 } })
  }
  addRoadContext(style)
  style.layers.push(
    {
      id: 'state',
      type: 'line',
      source: 'border',
      paint: { 'line-color': '#f1f6de', 'line-opacity': 0.5, 'line-dasharray': [5, 5], 'line-width': 1.35 },
    },
    {
      id: 'shadow',
      type: 'line',
      source: 'route',
      layout: lineLayout,
      paint: { 'line-color': mapColours.ink, 'line-width': 6, 'line-opacity': 0.84 },
    },
    {
      id: 'trail',
      type: 'line',
      source: 'route',
      filter: ['==', ['get', 'transfer'], false],
      layout: lineLayout,
      paint: { 'line-color': mapColours.trail, 'line-width': 3.35 },
    },
    {
      id: 'truck',
      type: 'line',
      source: 'route',
      filter: ['==', ['get', 'transfer'], true],
      paint: { 'line-color': mapColours.transfer, 'line-width': 2.25, 'line-dasharray': [2, 3] },
    },
    {
      id: 'current',
      type: 'line',
      source: 'active',
      layout: lineLayout,
      paint: { 'line-color': '#fff2c1', 'line-width': 4.25 },
    },
    {
      id: 'dots',
      type: 'circle',
      source: 'markers',
      paint: {
        'circle-color': [
          'match',
          ['get', 'kind'],
          'camp',
          mapColours.camp,
          'repair',
          mapColours.repair,
          'graphic',
          '#9eacbe',
          'personal',
          '#b8eca5',
          '#fff4d5',
        ],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 3.6, 9, 5, 12, 7.5],
        'circle-stroke-color': mapColours.ink,
        'circle-stroke-width': 1.66,
      },
    },
  )
  return { light: style, dark: style }
}
