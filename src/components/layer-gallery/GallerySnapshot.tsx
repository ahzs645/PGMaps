import { useEffect, useEffectEvent, useState } from 'react'
import type { GeoJSONSource, LayerSpecification } from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { desktopBridge } from '@/lib/desktop/bridge'
import { BC_DATA_MAPPER_ORIGIN } from '@/lib/desktop/contract'
import { fetchJson } from '@/lib/fetchJson'
import { snapshotColor } from '@/lib/layerGallery/snapshot'
import type { SnapshotAccess } from '@/lib/layerGallery/types'
import type { GalleryEntry } from './useLayerGallery'

function style(id: string, access: SnapshotAccess, opacity: number): LayerSpecification {
  const base = { id, source: id, minzoom: access.minZoom }
  const color = snapshotColor(access)
  switch (access.geometry) {
    case 'line':
      return {
        ...base,
        type: 'line',
        paint: {
          'line-color': color,
          'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1, 13, 3],
          'line-opacity': opacity,
        },
      }
    case 'polygon':
      return {
        ...base,
        type: 'fill',
        paint: { 'fill-color': color, 'fill-opacity': opacity, 'fill-outline-color': color },
      }
    case 'point':
      return {
        ...base,
        type: 'circle',
        paint: {
          'circle-color': color,
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 2, 15, 5],
          'circle-stroke-width': 1,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-opacity': opacity,
          'circle-opacity': opacity,
        },
      }
  }
}

async function load(url: string, signal: AbortSignal) {
  const data = await fetchJson<GeoJSON.FeatureCollection>(url, signal)
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features) || !data.features.length)
    throw Error('Missing data')
  return data
}

/** Start at the display zoom and keep one source across pans, zooms, opacity changes and refreshes. */
export function GallerySnapshot({
  id,
  entry,
  access,
  beforeId,
}: {
  id: string
  entry: GalleryEntry
  access: SnapshotAccess
  beforeId?: string
}) {
  const { map } = useMap()
  const {
    choice: { opacity, style: mode },
    layer: { credit, label },
  } = entry
  const live = mode === 'live' && desktopBridge() && access.live
  const [note, setNote] = useState('')
  const [retry, setRetry] = useState(0)
  const draw = useEffectEvent((data: GeoJSON.FeatureCollection) => {
    if (!map) return
    if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data, attribution: credit, generateId: true })
    if (!map.getLayer(id))
      map.addLayer(style(id, access, opacity), beforeId && map.getLayer(beforeId) ? beforeId : undefined)
  })

  useEffect(() => {
    if (!map) return
    return () => {
      if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(id)) map.removeSource(id)
    }
  }, [map, id])

  useEffect(() => {
    if (!map) return
    const controller = new AbortController()
    const { signal } = controller
    let current: GeoJSON.FeatureCollection | undefined
    let started = false
    const restore = () => {
      if (current && !map.getLayer(id)) draw(current)
    }
    const read = async () => {
      if (started || map.getZoom() < access.minZoom) return
      started = true
      setNote(live ? 'Reading current data…' : 'Loading…')
      try {
        let fallback = false
        const data = live
          ? await load(BC_DATA_MAPPER_ORIGIN + '/power/' + live, signal).catch(() => {
              signal.throwIfAborted()
              fallback = true
              return load(access.path, signal)
            })
          : await load(access.path, signal)
        if (signal.aborted) return
        current = data
        const source = map.getSource<GeoJSONSource>(id)
        if (source) source.setData(data)
        restore()
        setNote(fallback ? 'Current data unavailable. Showing the saved snapshot.' : '')
      } catch {
        if (!signal.aborted) setNote('Could not load this layer.')
      }
    }
    void read()
    map.on('zoomend', read)
    map.on('styledata', restore)
    return () => {
      controller.abort()
      map.off('zoomend', read)
      map.off('styledata', restore)
    }
  }, [map, id, access, live, retry])

  useEffect(() => {
    if (!map?.getLayer(id)) return
    const kind = access.geometry === 'point' ? 'circle' : access.geometry === 'line' ? 'line' : 'fill'
    map.setPaintProperty(id, `${kind}-opacity` as const, opacity)
    if (kind === 'circle') map.setPaintProperty(id, 'circle-stroke-opacity', opacity)
  }, [map, id, opacity, access])
  if (!note) return null
  return (
    <div role="status" className="pointer-events-auto rounded-md border bg-background/95 px-2 py-1 text-xs shadow-sm">
      {label} · {note}{' '}
      {!note.endsWith('…') && (
        <button type="button" className="text-link underline" onClick={() => setRetry((n) => n + 1)}>
          Retry
        </button>
      )}
    </div>
  )
}
