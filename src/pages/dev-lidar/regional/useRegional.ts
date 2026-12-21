import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Map } from 'maplibre-gl'
import { regionalGrid, regionalTops, type RegionalLayer } from './layers'

export const TOP_LAYER = 'regional-treetops'
const GRID_LAYER = 'regional-grid'

function remove(map: Map, id: string) {
  if (!map.getStyle()) return
  if (map.getLayer(id)) map.removeLayer(id)
  if (map.getSource(id)) map.removeSource(id)
}
export function useRegional(
  map: RefObject<Map | null>,
  ready: boolean,
  styleRevision: number,
  layer: RegionalLayer | null,
  visible: boolean,
  opacity: number,
  tops: boolean,
) {
  const current = useRef<{ layer: RegionalLayer; sample: (lon: number, lat: number) => number | null } | null>(null)
  const [failure, setFailure] = useState('')
  const [loaded, setLoaded] = useState<RegionalLayer | null>(null)
  const [topError, setTopError] = useState('')
  useEffect(() => {
    const instance = map.current
    if (!ready || !instance || !layer) return
    const abort = new AbortController()
    regionalGrid(layer, abort.signal)
      .then((grid) => {
        if (abort.signal.aborted) return
        instance.addSource(GRID_LAYER, {
          type: 'canvas',
          canvas: grid.canvas,
          animate: false,
          coordinates: layer.coordinates as [[number, number], [number, number], [number, number], [number, number]],
        })
        instance.addLayer(
          {
            id: GRID_LAYER,
            type: 'raster',
            source: GRID_LAYER,
            layout: { visibility: 'none' },
            paint: { 'raster-resampling': 'nearest', 'raster-fade-duration': 0 },
          },
          'roofs-fill',
        )
        current.current = { layer, sample: grid.sample }
        setLoaded(layer)
        setFailure('')
      })
      .catch((e) => {
        if (!abort.signal.aborted) setFailure(String(e))
      })
    return () => {
      abort.abort()
      current.current = null
      remove(instance, GRID_LAYER)
      setLoaded(null)
      setFailure('')
    }
  }, [map, ready, styleRevision, layer])
  useEffect(() => {
    if (ready && map.current && loaded === layer && layer && map.current.getLayer(GRID_LAYER)) {
      map.current.setPaintProperty(GRID_LAYER, 'raster-opacity', opacity)
      map.current.setLayoutProperty(GRID_LAYER, 'visibility', visible ? 'visible' : 'none')
    }
  }, [map, ready, styleRevision, loaded, layer, opacity, visible])
  useEffect(() => {
    const instance = map.current
    if (!ready || !instance || !tops) return
    const abort = new AbortController()
    regionalTops(abort.signal)
      .then((data) => {
        if (abort.signal.aborted) return
        instance.addSource(TOP_LAYER, { type: 'geojson', data })
        instance.addLayer({
          type: 'circle',
          source: TOP_LAYER,
          id: TOP_LAYER,
          paint: {
            'circle-color': '#ffcd38',
            'circle-stroke-color': '#49300b',
            'circle-stroke-width': 0.8,
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 1, 19, 4],
          },
        })
        setTopError('')
      })
      .catch((e) => {
        if (!abort.signal.aborted) setTopError(String(e))
      })
    return () => {
      abort.abort()
      remove(instance, TOP_LAYER)
      setTopError('')
    }
  }, [map, ready, styleRevision, tops])
  return { current, notice: topError || failure || (layer && layer !== loaded ? 'Loading regional grid…' : '') }
}
