import { Eye, EyeOff } from 'lucide-react'
import type { MapEventType } from 'maplibre-gl'
import { useCallback, useEffect, useState } from 'react'

import { useMap } from '@/components/ui/map'
import { registerMapLayerOrder } from '@/components/ui/map-layer-order'
import { MapLineLayer } from '@/components/ui/map-layers'
import { SidebarSection } from '@/components/ui/map-panels'
import { ToggleRow } from '@/components/ui/toggle-row'
import { fetchJson } from '@/lib/fetchJson'
import type { ExplorerLineOverlay } from '@/lib/projectPackages'

import type { ExplorerFeature } from './featureTypes'

export function useLineOverlays(feature: ExplorerFeature<'line-overlays'> | undefined) {
  const [visibility, setVisibility] = useState<Record<string, boolean>>({})
  const [errors, setErrors] = useState<Record<string, boolean>>({})
  const fail = useCallback((id: string) => setErrors((old) => (old[id] ? old : { ...old, [id]: true })), [])
  return {
    layers: feature?.layers ?? [],
    visible: (layer: ExplorerLineOverlay) => visibility[layer.id] ?? layer.visible,
    toggle: (layer: ExplorerLineOverlay) => {
      setErrors((old) => ({ ...old, [layer.id]: false }))
      setVisibility((old) => ({ ...old, [layer.id]: !(old[layer.id] ?? layer.visible) }))
    },
    errors,
    fail,
  }
}

export type LineOverlayState = ReturnType<typeof useLineOverlays>

export function LineOverlaysFeature({ title, state }: { title: string; state: LineOverlayState }) {
  return (
    <SidebarSection title={title} className="p-3">
      <div className="space-y-1.5">
        {state.layers.map((layer) => {
          const active = state.visible(layer)
          const Icon = active ? Eye : EyeOff
          return (
            <ToggleRow
              key={layer.id}
              label={layer.label}
              active={active}
              onClick={() => state.toggle(layer)}
              description={state.errors[layer.id] ? 'Unavailable · toggle off and on to retry' : layer.credit}
              activeClassName="border-border bg-muted/40 text-foreground dark:bg-muted/40 dark:text-foreground"
              leading={<span className="h-[3px] w-5 rounded-full" style={{ backgroundColor: layer.color }} />}
              trailing={<Icon className="size-3.5" aria-hidden="true" />}
            />
          )
        })}
      </div>
    </SidebarSection>
  )
}

type LineProps = { order: number; fail: LineOverlayState['fail'] }

function FileLines({ layer, order, fail }: LineProps & { layer: Extract<ExplorerLineOverlay, { format: 'geojson' }> }) {
  const [data, setData] = useState<GeoJSON.FeatureCollection | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    fetchJson<GeoJSON.FeatureCollection>(layer.data, controller.signal)
      .then((collection) => {
        if (controller.signal.aborted) return
        if (
          collection.type !== 'FeatureCollection' ||
          !collection.features.length ||
          !collection.features.every((f) => f.geometry?.type === 'LineString' || f.geometry?.type === 'MultiLineString')
        ) {
          fail(layer.id)
          return
        }
        setData(collection)
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(layer.id)
      })
    return () => controller.abort()
  }, [layer, fail])

  if (!data) return null
  return (
    <MapLineLayer
      interactive={false}
      layerOrder={order}
      data={data}
      sourceKey={`explorer-${layer.id}`}
      color={layer.color}
      width={['interpolate', ['linear'], ['zoom'], 0, 0.7, 4, 1.2, 8, 2]}
      opacity={0.74}
    />
  )
}

function TileLines({ layer, order, fail }: LineProps & { layer: Extract<ExplorerLineOverlay, { format: 'vector' }> }) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
    const id = `explorer-lines-${layer.id}`
    const onError = (event: MapEventType['error']) => {
      if ('sourceId' in event && event.sourceId === id) fail(layer.id)
    }
    map.on('error', onError)
    map.addSource(id, { type: 'vector', tiles: [layer.tiles], maxzoom: 14 })
    map.addLayer({
      id,
      source: id,
      'source-layer': layer.sourceLayer,
      type: 'line',
      filter: ['>=', ['to-number', ['get', layer.minimum.field], 0], layer.minimum.value],
      paint: {
        'line-color': layer.color,
        'line-width': ['interpolate', ['linear'], ['zoom'], 0, 0.48, 5, 1, 10, 2],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 0, 0.58, 6, 0.8],
      },
    })
    const unregister = registerMapLayerOrder(map, [id], order)
    return () => {
      unregister()
      map.off('error', onError)
      // Leaving the project can dispose the parent map before child effects run.
      if (!map.getStyle()) return
      if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(id)) map.removeSource(id)
    }
  }, [map, isLoaded, layer, order, fail])
  return null
}

export function LineOverlaysMapFeature({ state }: { state: LineOverlayState }) {
  return state.layers.map((layer, order) =>
    !state.visible(layer) ? null : layer.format === 'vector' ? (
      <TileLines key={layer.id} layer={layer} order={order} fail={state.fail} />
    ) : (
      <FileLines key={layer.id} layer={layer} order={order} fail={state.fail} />
    ),
  )
}
