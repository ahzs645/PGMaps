import { useCallback, useEffect, useRef, useState } from 'react'
import type { Layer } from '@deck.gl/core'
import { useMap, type MapRef } from '@/components/ui/map'
import { useDeckOverlay } from '@/components/ui/map-deck'
import type { canopyRenderer } from '../vegetation'
import { staticLayers, vehicleLayers, type ModelScene, type Vehicle } from './modelLayers'

/** Models are resized at quarter steps of zoom, not on every frame. */
const zoomStep = (map: MapRef) => Math.round(map.getZoom() * 4) / 4

/** Draws the solid models and keeps their size and ground right as the map moves. */
export default function TwinModels({
  scene,
  vehicles,
  trees,
  flying,
}: {
  scene: ModelScene
  vehicles: readonly Vehicle[]
  trees: boolean
  /** The camera is being flown, so the trees are redrawn as it goes. */
  flying: boolean
}) {
  const { map, isLoaded } = useMap()
  const overlay = useDeckOverlay()
  const [canopy, setCanopy] = useState<ReturnType<typeof canopyRenderer> | null>(null)
  const wanted = trees && scene.site.lines.some((line) => line.supports?.canopy)
  useEffect(() => {
    if (!map || !wanted || canopy) return
    let current = true
    import('../vegetation')
      .then(({ canopyRenderer }) => {
        if (current) setCanopy(() => canopyRenderer(map))
      })
      .catch((error) => console.warn('The scanned treetops did not load', error))
    return () => {
      current = false
    }
  }, [map, wanted, canopy])

  const still = useRef<Layer[]>([])
  const moving = useRef(vehicles)
  const push = useCallback(() => {
    if (!map) return
    overlay.current?.setProps({
      // deck.gl keeps a layer's buffers by its id, and drops the object of one it has hidden: hand it copies.
      layers: [...still.current.map((layer) => layer.clone({})), ...vehicleLayers(map, moving.current, zoomStep(map))],
    })
  }, [map, overlay])
  useEffect(() => {
    if (!map || !isLoaded) return
    let drawn = ''
    let leaves: Layer | null = null
    const refresh = (event?: { type: string }) => {
      const zoom = zoomStep(map)
      const [step] = drawn.split(',')
      if (map.isMoving() && !flying && step === String(zoom)) return
      const { lng, lat } = map.getCenter()
      // Terrain arrives after the camera stops, and `idle` says when: draw again then, but only if it changed.
      const heights = [map.getCenter(), map.getBounds().getNorthWest(), map.getBounds().getSouthEast()].map((at) =>
        map.queryTerrainElevation(at)?.toFixed(1),
      )
      const key = [
        zoom,
        ...(flying ? [lng.toFixed(2), lat.toFixed(2)] : [lng.toFixed(5), lat.toFixed(5), ...heights]),
      ].join()
      const next = wanted && canopy && zoom >= 14.5 ? canopy(event?.type === 'idle', flying) : null
      if (key === drawn && next === leaves) return
      drawn = key
      leaves = next
      still.current = [...(leaves ? [leaves] : []), ...staticLayers(map, scene, zoom)]
      push()
    }
    refresh()
    map.on('idle', refresh)
    map.on('zoom', refresh)
    map.on('move', refresh)
    map.on('moveend', refresh)
    return () => {
      map.off('idle', refresh)
      map.off('zoom', refresh)
      map.off('move', refresh)
      map.off('moveend', refresh)
    }
  }, [map, isLoaded, push, scene, wanted, canopy, flying])

  // Vehicles step once a second; the rest stays as it is.
  useEffect(() => {
    moving.current = vehicles
    if (isLoaded) push()
  }, [isLoaded, vehicles, push])
  return null
}
