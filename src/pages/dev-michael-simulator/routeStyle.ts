/// <reference lib="es2021.weakref" />
import * as maplibregl from 'maplibre-gl'
import { RecentCache } from '@/lib/recentCache'
import { yieldToHost } from '../dev-forestry-roads/cooperative'
import { detailSize, minzoom, maxzoom, reliefTile } from './matching/detailRelief'
import { border, mapColours, shadedRelief } from './chart'
import { west, east, south, north, type Elevations } from './relief'
import { stops } from './core/trip'
import { legs } from './core/route'
import { addRoadContext, osmCredit } from './matching/roads'

export const stopPins: GeoJSON.FeatureCollection<GeoJSON.Point> = {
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
const protocol = 'pgmaps-nevada'
const blank = new ArrayBuffer(0)
// MapLibre retains the protocol for the life of the tab. Keep the 16-bit
// grid and its cache collectible when the simulator closes. All maps read
// the same static dataset. Reuse 24 recent 256² tiles (at most 6 MiB).
let samples: WeakRef<Uint16Array> | undefined
const caches = new WeakMap<Uint16Array, RecentCache<string, ReturnType<typeof reliefTile>>>()
async function loadRelief({ url }: { url: string }, { signal }: AbortController) {
  signal.throwIfAborted()
  const match = /^pgmaps-nevada:\/\/(\d+)\/(\d+)\/(\d+)$/.exec(url)
  const fine = samples?.deref()
  if (!match || !fine) return { data: blank }
  const cache = caches.get(fine)!
  // MapLibre may request a full viewport of new tiles in one task. Give
  // the browser a chance to paint and cancel stale requests between them.
  if (cache.get(url) === undefined) await yieldToHost()
  signal.throwIfAborted()
  let pixels = cache.get(url)
  if (pixels === undefined) {
    pixels = reliefTile(fine, Number(match[1]), Number(match[2]), Number(match[3]))
    cache.set(url, pixels)
  }
  if (!pixels) return { data: blank }
  const bitmap = await createImageBitmap(new ImageData(pixels, detailSize, detailSize))
  if (signal.aborted) bitmap.close()
  signal.throwIfAborted()
  return { data: bitmap }
}

function addDetail(style: maplibregl.StyleSpecification, fine: Uint16Array) {
  if (typeof WeakRef === 'undefined' || typeof createImageBitmap === 'undefined') return
  if (!samples) maplibregl.addProtocol(protocol, loadRelief)
  samples = new WeakRef(fine)
  if (!caches.has(fine)) caches.set(fine, new RecentCache(24))
  const id = 'terrain-detail'
  style.sources[id] = {
    type: 'raster',
    tiles: [protocol + '://{z}/{x}/{y}'],
    tileSize: detailSize,
    minzoom,
    maxzoom,
    bounds: [west, south, east, north],
  }
  style.layers.push({
    id,
    type: 'raster',
    source: id,
    minzoom: 9,
    paint: {
      'raster-fade-duration': 0,
      'raster-opacity': ['interpolate', ['linear'], ['zoom'], 9, 0, 11, 1],
    },
  })
}

export function routeStyle(grid: Elevations | null) {
  const style: maplibregl.StyleSpecification = {
    version: 8,
    sources: {
      route: { type: 'geojson', data: trails, attribution: osmCredit },
      markers: { type: 'geojson', data: stopPins },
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
    if (grid.fine) addDetail(style, grid.fine)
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
