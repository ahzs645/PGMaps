import { pictureInk, usePictureLight } from '@/lib/theme/picture'
import { useEffect, useMemo, useState } from 'react'
import type { LayerSpecification, Map as MapLibre } from 'maplibre-gl'
import { destination } from '@/features/terrain-viewshed/model'
import { sourceId } from './layers'
import type { Earthquake } from './earthquakes'
import { PLATE_CREDIT, PLATE_URL, readLines, shaking, type Linework } from './earthquakeContext'
import { FAULT_CREDIT, FAULT_SOURCE, FAULT_URL, faultSections } from './faultSections'
import { readJson } from './transport'

export const DEFAULT_PROFILE = { radius: 250, showPlates: false, showShaking: true, showFaults: false }

async function plates(url: string, signal: AbortSignal) {
  const result = readLines((await readJson(url, signal)).json, 'plates')
  if (!result.features.length) throw new Error('No plate boundaries')
  return result
}

function useProduct<T>(key: string | null, read: (key: string, signal: AbortSignal) => Promise<T>, version?: number) {
  const [result, setResult] = useState<{ key: string; version?: number; data: T | 'error' }>()
  // Release retired overlays, including when the user switches an optional
  // layer off and then back on with the same URL.
  if (result && (result.key !== key || result.version !== version)) setResult(undefined)
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const { signal } = controller
    read(key, signal).then(
      (data) => {
        if (!signal.aborted) setResult({ key, version, data })
      },
      () => {
        if (!signal.aborted) setResult({ key, version, data: 'error' })
      },
    )
    return () => controller.abort()
  }, [key, read, version])
  // Do not display a previous event's intensity contours while the next loads.
  return key && result?.key === key && result.version === version ? result.data : undefined
}

const PLATES = 'weather-studio-plate-boundaries'
const MMI = 'weather-studio-estimated-shaking'
const AREA = 'weather-studio-selected-quake'
const UNDER_POINTS = sourceId('earthquakes') + '-halo'

function overlay(
  map: MapLibre,
  source: string,
  data: GeoJSON.FeatureCollection,
  layers: LayerSpecification[],
  attribution: string,
  before?: string,
) {
  function add() {
    if (map.getSource(source)) return
    map.addSource(source, { type: 'geojson', data, attribution })
    for (const layer of layers) map.addLayer(layer, before && map.getLayer(before) ? before : undefined)
  }
  add()
  map.on('style.load', add)
  return () => {
    map.off('style.load', add)
    if (!map.getStyle()) return
    for (const layer of layers) if (map.getLayer(layer.id)) map.removeLayer(layer.id)
    if (map.getSource(source)) map.removeSource(source)
  }
}

function linework(map: MapLibre, source: string, data: Linework, light: boolean) {
  const plate = source === PLATES
  const fault = source === FAULT_SOURCE
  const layers: LayerSpecification[] = [
    // The sources' own colours run to pale cyan and yellow, so edge them on a light map.
    ...(light
      ? [
          {
            id: source + '-edge',
            type: 'line' as const,
            source,
            paint: {
              'line-width': fault ? 3.2 : plate ? 2.6 : 4,
              'line-color': pictureInk(true).text,
              'line-opacity': 0.55,
            },
          },
        ]
      : []),
    {
      id: source + '-line',
      type: 'line',
      source,
      paint: {
        'line-width': fault ? ['interpolate', ['linear'], ['zoom'], 2, 0.65, 6, 1.8, 10, 2.6] : plate ? 1.4 : 2.2,
        'line-color': ['get', 'color'],
        'line-opacity': plate ? 0.8 : 1,
        ...(plate ? { 'line-dasharray': [5, 2] } : {}),
      },
    },
    {
      id: source + '-labels',
      type: 'symbol',
      source,
      minzoom: fault ? 7 : plate ? 3 : 5,
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 250,
        'text-field': ['get', 'label'],
        'text-font': ['Arial Bold', 'sans-serif'],
        'text-size': 11,
      },
      paint: { 'text-color': ['get', 'color'], 'text-halo-width': 2, 'text-halo-color': '#0a111b' },
    },
  ]
  const credit = fault ? FAULT_CREDIT : plate ? PLATE_CREDIT : 'USGS ShakeMap'
  return overlay(map, source, data, layers, credit, UNDER_POINTS)
}

function selectedArea(event: Earthquake, radius: number) {
  const [lng, lat] = event.geometry.coordinates
  const points: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: event.geometry, properties: {} }],
  }
  // The map is in Web Mercator. Do not stretch rings over a pole.
  if (Math.abs(lat) + radius / 110 < 85) {
    const ring = Array.from({ length: 121 }, (_, i) => {
      const p = destination({ lng, lat }, i * 3, radius * 1000)
      return [p.lng, p.lat]
    })
    points.features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: ring }, properties: {} })
  }
  return points
}

export function useEarthquakeLayers(
  map: MapLibre | null,
  focus: Earthquake | undefined,
  { radius, showPlates, showShaking, showFaults }: typeof DEFAULT_PROFILE,
) {
  const light = usePictureLight()
  const boundaries = useProduct(focus && showPlates ? PLATE_URL : null, plates)
  const shake = useProduct(showShaking && focus?.hasShakeMap ? focus.eventId : null, shaking, focus?.eventVersion)
  const faults = useProduct(focus && showFaults ? FAULT_URL : null, faultSections)
  const data = useMemo(() => (focus ? selectedArea(focus, radius) : null), [focus, radius])
  useEffect(() => {
    if (map && faults && faults !== 'error') return linework(map, FAULT_SOURCE, faults.lines, light)
  }, [map, faults, light])
  useEffect(() => {
    if (map && boundaries && boundaries !== 'error') return linework(map, PLATES, boundaries, light)
  }, [map, boundaries, light])
  useEffect(() => {
    if (map && shake && shake !== 'error' && shake.contours?.features.length)
      return linework(map, MMI, shake.contours, light)
  }, [map, shake, light])
  useEffect(() => {
    if (!map || !data) return
    const layers: LayerSpecification[] = [
      {
        id: AREA + '-radius',
        type: 'line',
        source: AREA,
        filter: ['==', ['geometry-type'], 'LineString'],
        paint: {
          'line-width': 1.3,
          'line-opacity': 0.8,
          'line-color': light ? '#0e7490' : '#62dce6',
          'line-dasharray': [2, 3],
        },
      },
      {
        id: AREA + '-marker',
        type: 'circle',
        source: AREA,
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': 14,
          'circle-color': 'transparent',
          'circle-stroke-color': pictureInk(light).text,
          'circle-stroke-width': 2,
        },
      },
    ]
    return overlay(map, AREA, data, layers, 'USGS')
  }, [map, data, light])
  const credit = [
    map && shake && shake !== 'error' && shake.contours?.features.length && 'ShakeMap',
    map && boundaries && boundaries !== 'error' && PLATE_CREDIT,
    map && faults && faults !== 'error' && FAULT_CREDIT,
  ]
    .filter(Boolean)
    .join(' · ')
  return { boundaries, shake, faults, credit }
}
