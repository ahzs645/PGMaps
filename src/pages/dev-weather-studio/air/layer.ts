import { addSymbolImage } from '@/lib/mapSheet/mapSymbols'
import { useEffect, useState } from 'react'
import type { Map as MapLibreMap, MapMouseEvent } from 'maplibre-gl'
import { showStationCard } from './StationCard'
import { getAqhiPlusColor } from '@/maps/aqmap/lib/aqhiScale'
import { BC_LICENSE, isStale, type AirStation } from './stations'

const SOURCE = 'weather-studio-air'
export const BC_STATIONS = `${SOURCE}-stations`
const WIND = `${SOURCE}-wind`

export function stationFeatures(
  stations: AirStation[],
  snapshot: boolean,
  now: number,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: stations.map((s) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
      properties: {
        id: s.id,
        color: getAqhiPlusColor(s.pm25),
        stale: snapshot || isStale(s.observed, now),
        // A meteorological direction points to the source. Show where air moves.
        ...(s.speedKmh && s.from !== null ? { to: (s.from + 180) % 360 } : {}),
      },
    })),
  }
}

// A small directional tip outside each dot, rotated around the station by MapLibre.
function arrowImage() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 72
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#f0f6fb'
  ctx.strokeStyle = '#101b28'
  ctx.lineJoin = 'round'
  ctx.lineWidth = 2.5
  ctx.moveTo(36, 3)
  ctx.lineTo(46, 20)
  ctx.lineTo(36, 17)
  ctx.lineTo(26, 20)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  return ctx.getImageData(0, 0, 72, 72)
}

function mount(map: MapLibreMap, data: GeoJSON.FeatureCollection<GeoJSON.Point>) {
  if (map.getSource(SOURCE)) return
  map.addSource(SOURCE, {
    type: 'geojson',
    data,
    attribution: `BC air stations © Province of British Columbia (<a href="${BC_LICENSE}" target="_blank" rel="noopener noreferrer">OGL-BC</a>)`,
  })
  map.addLayer({
    id: BC_STATIONS,
    type: 'circle',
    source: SOURCE,
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 4, 7, 6, 11, 7],
      'circle-color': ['get', 'color'],
      'circle-stroke-width': 1.7,
      'circle-stroke-color': ['case', ['get', 'stale'], '#ffbf66', '#0a111b'],
      'circle-opacity': ['case', ['get', 'stale'], 0.55, 1],
    },
  })
  const image = arrowImage()
  if (!image) return
  if (!map.hasImage(WIND)) addSymbolImage(map, { id: WIND, image, pixelRatio: 2 })
  map.addLayer({
    id: WIND,
    type: 'symbol',
    source: SOURCE,
    filter: ['has', 'to'],
    layout: {
      'icon-image': WIND,
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'icon-pitch-alignment': 'viewport',
      'icon-rotation-alignment': 'map',
      'icon-rotate': ['get', 'to'],
    },
    paint: { 'icon-opacity': ['case', ['get', 'stale'], 0.55, 1] },
  })
}

export function useStationPick(map: MapLibreMap | null, layer: string) {
  const [id, select] = useState<string>()
  // Register ahead of polygon hazards so a station click opens only one detail.
  useEffect(() => {
    if (!map) return
    function click(event: MapMouseEvent) {
      if (!map?.style || !map.getLayer(layer)) return
      const { x, y } = event.point
      const [feature] = event.defaultPrevented
        ? []
        : map.queryRenderedFeatures(
            [
              [x - 3, y - 3],
              [x + 3, y + 3],
            ],
            { layers: [layer] },
          )
      if (feature) event.preventDefault()
      select(feature?.properties.id)
    }
    map.on('click', click)
    return () => {
      map.off('click', click)
    }
  }, [map, layer])
  return [id, select] as const
}

export function useStationLayer(map: MapLibreMap | null, stations: AirStation[], snapshot: boolean, now: number) {
  const [id, select] = useStationPick(map, BC_STATIONS)
  const current = stations.find((s) => s.id === id)
  const stale = current ? isStale(current.observed, now) : false

  useEffect(() => {
    if (!map || !stations.length) return
    const data = stationFeatures(stations, snapshot, now)
    const install = () => mount(map, data)
    if (map.getStyle()) install()
    map.on('style.load', install)
    return () => {
      map.off('style.load', install)
      if (!map.getStyle()) return
      if (map.getLayer(WIND)) map.removeLayer(WIND)
      if (map.getLayer(BC_STATIONS)) map.removeLayer(BC_STATIONS)
      if (map.hasImage(WIND)) map.removeImage(WIND)
      if (map.getSource(SOURCE)) map.removeSource(SOURCE)
    }
  }, [map, stations, snapshot, now])

  useEffect(() => {
    if (!map || !current) return
    return showStationCard(map, current, snapshot, stale, () => select(undefined))
  }, [map, current, stale, snapshot, select])

  return {
    current,
    inspect: (id: string) => {
      const item = stations.find((s) => s.id === id)
      select(item?.id)
      if (item && map) map.easeTo({ center: [item.lng, item.lat], zoom: Math.max(map.getZoom(), 10), duration: 500 })
    },
  }
}
