import { pictureInk, usePictureLight } from '@/lib/theme/picture'
import { useEffect, useRef } from 'react'
import type { CanvasSource, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import fraser from './fraser.json'
import { velocityColor } from './colors'
import { inverseNorthing, mercatorNorthing } from '../fields/view'
import { PALETTE } from '../storm/transfer'
import { columnMaximum } from './cores'
import type { RadarPalette } from './useRadarPalette'
import { RADAR_OFFSET, RADAR_SCALE, type RadarVolume } from './types'

const ID = 'weather-studio-radar-volume'
const FEATURES = ID + '-features'
const LAYERS = [ID, ID + '-extent', ID + '-line', ID + '-trail', ID + '-core', ID + '-peak']
export { radarLegend, velocityLegend } from './colors'

/**
 * The archive is uniform in latitude, MapLibre in projected northing. Sample
 * original columns at projected row centres, preserving empty slots and the
 * same colour transfer as the 3D view. Doppler never mixes nearby gates.
 */
export function paintRadar(volume: RadarVolume, rows: number, minimum: number, velocity = false, colors?: Uint8Array) {
  const { width, height, bounds } = volume
  const north = mercatorNorthing(bounds[3])
  const south = mercatorNorthing(bounds[1])
  const pixels = new Uint8ClampedArray(width * rows * 4)
  const maxima = velocity ? null : columnMaximum(volume)
  const cutoff = Math.max(2, minimum * RADAR_SCALE + RADAR_OFFSET)
  for (let row = 0; row < rows; row++) {
    const latitude = inverseNorthing(north + ((south - north) * (row + 0.5)) / rows)
    const y = Math.floor((height * (latitude - bounds[1])) / (bounds[3] - bounds[1]))
    for (let x = 0; x < width; x++) {
      const offset = (row * width + x) * 4
      if (!maxima) {
        const code = volume.velocity?.data[y * width + x]
        const color = code === undefined ? null : velocityColor(code)
        if (color) pixels.set(color, offset)
        continue
      }
      const code = maxima[y * width + x]
      if (code < cutoff) continue
      const lut = colors ?? PALETTE
      pixels[offset] = lut[code * 4]
      pixels[offset + 1] = lut[code * 4 + 1]
      pixels[offset + 2] = lut[code * 4 + 2]
      // Fade weak returns to leave some geographic context beneath them.
      pixels[offset + 3] = colors ? colors[code * 4 + 3] : Math.min(255, Math.max(45, 45 + (code - RADAR_OFFSET) * 3))
    }
  }
  return pixels
}

export function radarFeatures(volume: RadarVolume, showCores: boolean, minimum = 0): GeoJSON.FeatureCollection {
  const [w, s, e, n] = volume.bounds
  const features: GeoJSON.Feature[] = [
    {
      type: 'Feature',
      properties: { kind: 'extent' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [w, s],
          [w, n],
          [e, n],
          [e, s],
          [w, s],
        ],
      },
    },
  ]
  // Mark the antenna at the measured location if it is inside the footprint.
  // A cropped replay can be entirely to one side of the radar.
  if (volume.radar) {
    const { longitude, latitude } = volume.radar
    if (longitude >= w && longitude <= e && latitude >= s && latitude <= n) {
      features.push({
        type: 'Feature',
        properties: { kind: 'site', label: volume.site },
        geometry: { type: 'Point', coordinates: [longitude, latitude] },
      })
    }
  }
  if (showCores) {
    for (const { trail, longitude, latitude, peak } of volume.cores ?? []) {
      if (peak < minimum) continue
      features.push({
        type: 'Feature',
        properties: { kind: 'core', label: peak + ' dBZ' },
        geometry: { type: 'Point', coordinates: [longitude, latitude] },
      })
      if (trail.length > 1)
        features.push({
          type: 'Feature',
          properties: { kind: 'trail' },
          geometry: { type: 'LineString', coordinates: trail },
        })
    }
  }
  return { type: 'FeatureCollection', features }
}

interface RadarMapOptions {
  map: MapLibreMap | null
  volume: RadarVolume | null
  beforeId?: string
  velocity?: boolean
  showCores?: boolean
  opacity?: number
  minimum?: number
  palette?: RadarPalette
}

function mountRadar(map: MapLibreMap, velocity: boolean, light: boolean, beforeId?: string) {
  const { text, halo } = pictureInk(light)
  const canvas = document.createElement('canvas')
  let current: RadarVolume | null = null
  let features: GeoJSON.FeatureCollection
  let opacity = 0
  let cutoff = 0
  let markers = true
  let colors: Uint8Array | undefined

  function clear() {
    current = null
    if (!map.getStyle()) return
    for (const id of LAYERS.slice().reverse()) if (map.getLayer(id)) map.removeLayer(id)
    if (map.getSource(FEATURES)) map.removeSource(FEATURES)
    if (map.getSource(ID)) map.removeSource(ID)
  }
  function attach() {
    if (!current || map.getLayer(ID)) return
    const [w, s, e, n] = current.bounds
    const anchor = beforeId && map.getLayer(beforeId) ? beforeId : undefined
    map.addSource(ID, {
      type: 'canvas',
      canvas,
      animate: false,
      coordinates: [
        [w, n],
        [e, n],
        [e, s],
        [w, s],
      ],
    })
    map.addLayer(
      {
        id: ID,
        type: 'raster',
        source: ID,
        paint: {
          'raster-resampling': velocity || colors ? 'nearest' : 'linear',
          'raster-fade-duration': 0,
          'raster-opacity': opacity,
          'raster-opacity-transition': { duration: 0 },
        },
      },
      anchor,
    )
    map.addSource(FEATURES, {
      type: 'geojson',
      data: features,
      attribution: current.site === 'MRMS' ? fraser.credit : 'Gridded from NOAA NEXRAD Level II',
    })
    map.addLayer(
      {
        id: ID + '-extent',
        type: 'line',
        source: FEATURES,
        filter: ['==', 'kind', 'extent'],
        paint: {
          'line-color': text,
          'line-opacity': 0.45,
          'line-width': 1,
          'line-dasharray': [4, 4],
        },
      },
      anchor,
    )
    map.addLayer(
      {
        id: ID + '-line',
        type: 'line',
        source: FEATURES,
        filter: ['==', 'kind', 'trail'],
        paint: {
          'line-color': '#071527',
          'line-opacity': 0.85,
          'line-width': 4,
        },
      },
      anchor,
    )
    map.addLayer(
      {
        id: ID + '-trail',
        type: 'line',
        source: FEATURES,
        filter: ['==', 'kind', 'trail'],
        paint: {
          'line-color': '#ffffff',
          'line-width': 1.8,
          'line-dasharray': [2, 1],
        },
      },
      anchor,
    )
    map.addLayer(
      {
        id: ID + '-core',
        type: 'circle',
        source: FEATURES,
        filter: ['in', 'kind', 'core', 'site'],
        paint: {
          'circle-radius': ['case', ['==', ['get', 'kind'], 'site'], 5, 4],
          'circle-color': ['case', ['==', ['get', 'kind'], 'site'], '#62dce6', '#071527'],
          'circle-stroke-width': 2,
          'circle-stroke-color': ['case', ['==', ['get', 'kind'], 'site'], '#071527', '#fff'],
        },
      },
      anchor,
    )
    map.addLayer(
      {
        id: ID + '-peak',
        type: 'symbol',
        source: FEATURES,
        filter: ['in', 'kind', 'core', 'site'],
        layout: {
          'text-field': ['get', 'label'],
          'text-font': ['Arial Bold', 'sans-serif'],
          'text-size': 12,
          'text-variable-anchor': ['top', 'bottom', 'right', 'left'],
          'text-radial-offset': 0.85,
        },
        paint: {
          'text-color': text,
          'text-halo-color': halo,
          'text-halo-width': 1.6,
        },
      },
      anchor,
    )
  }
  // A static CanvasSource skips uploads when it has no visible tiles.
  // Re-upload the newest frame when panning back into view.
  function refresh() {
    const source = current && map.getSource<CanvasSource>(ID)
    if (!source) return
    source.play()
    source.pause()
  }
  function moved() {
    if (current) map.once('render', refresh)
  }
  map.on('style.load', attach)
  map.on('moveend', moved)
  return {
    update(volume: RadarVolume | null, showCores: boolean, alpha: number, minimum: number, nextColors?: Uint8Array) {
      if (!volume || !alpha || (velocity && !volume.velocity)) {
        if (current) clear()
        return
      }
      if (current && (current.site !== volume.site || current.bounds.some((v, i) => v !== volume.bounds[i]))) clear()
      const changedFeatures = current !== volume || cutoff !== minimum || markers !== showCores
      const changedPixels = current !== volume || cutoff !== minimum || colors !== nextColors
      const changeSampling = Boolean(colors) !== Boolean(nextColors)
      const changedOpacity = opacity !== alpha
      current = volume
      opacity = alpha
      markers = showCores
      cutoff = minimum
      colors = nextColors
      if (changedPixels) {
        const ctx = canvas.getContext('2d')!
        canvas.width = volume.width
        canvas.height = volume.height * 3
        canvas.dataset.validTime = volume.time
        canvas.dataset.product = velocity ? 'velocity' : 'reflectivity'
        if (velocity && volume.velocity) canvas.dataset.sweepTime = volume.velocity.time
        ctx.putImageData(
          new ImageData(paintRadar(volume, canvas.height, minimum, velocity, colors), canvas.width, canvas.height),
          0,
          0,
        )
      }
      if (changedFeatures) features = radarFeatures(volume, showCores && !velocity, minimum)
      if (!map.getLayer(ID)) {
        if (map.isStyleLoaded() || (beforeId && map.getLayer(beforeId))) attach()
        return
      }
      if (changeSampling) map.setPaintProperty(ID, 'raster-resampling', colors ? 'nearest' : 'linear')
      if (changedPixels) refresh()
      if (changedOpacity) map.setPaintProperty(ID, 'raster-opacity', opacity)
      if (changedFeatures) map.getSource<GeoJSONSource>(FEATURES)?.setData(features)
    },
    dispose() {
      map.off('style.load', attach)
      map.off('moveend', moved)
      map.off('render', refresh)
      clear()
    },
  }
}

/** Keep the same MapLibre sources mounted through a complete replay. */
export function useRadarMap({
  map,
  volume,
  beforeId,
  opacity = 0.92,
  minimum = 0,
  showCores = true,
  velocity = false,
  palette,
}: RadarMapOptions) {
  const colors = velocity ? undefined : palette?.table?.colors
  const light = usePictureLight()
  const owner = useRef<ReturnType<typeof mountRadar> | null>(null)
  useEffect(() => {
    if (!map) return
    const mounted = mountRadar(map, velocity, light, beforeId)
    owner.current = mounted
    return () => {
      mounted.dispose()
      owner.current = null
    }
  }, [map, beforeId, velocity, light])
  useEffect(() => {
    owner.current?.update(volume, showCores, opacity, minimum, colors)
  }, [map, beforeId, volume, showCores, opacity, minimum, velocity, colors, light])
}
