import { useCallback, useEffect, useRef, useState } from 'react'
import type { Layer } from '@deck.gl/core'
import { metresBetween } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { useMap } from '@/components/ui/map'
import { useDeckOverlay } from '@/components/ui/map-deck'
import type { canopyRenderer } from '../vegetation'
import { staticLayers, vehicleLayers, type ModelScene, type Vehicle } from './modelLayers'

/** Vehicles are told where to be once a second and drive there in between. */
const STEP_MS = 1000
/** A jump this long is another mission or another place, not driving. */
const JUMP_METRES = 6000
const sameVehicle = (a: Vehicle, b: Vehicle) =>
  a.id === b.id &&
  a.kind === b.kind &&
  a.bearing === b.bearing &&
  a.point[0] === b.point[0] &&
  a.point[1] === b.point[1]

const between = (from: Vehicle, to: Vehicle, share: number): Vehicle => {
  const turn = ((((to.bearing - from.bearing) % 360) + 540) % 360) - 180
  return {
    ...to,
    point: [
      from.point[0] + (to.point[0] - from.point[0]) * share,
      from.point[1] + (to.point[1] - from.point[1]) * share,
    ],
    bearing: from.bearing + turn * share,
  }
}

/** Draws the solid models and keeps their size and ground right on every frame the map moves. */
export default function TwinModels({
  scene,
  vehicles,
  trees,
  flying,
  hidden,
  animate,
}: {
  scene: ModelScene
  vehicles: readonly Vehicle[]
  trees: boolean
  /** The camera is being flown, so the trees are redrawn as it goes. */
  flying: boolean
  /** Another page covers the map. */
  hidden: boolean
  /** With motion off, show the reported position without animating between reports. */
  animate: boolean
}) {
  const { map, isLoaded } = useMap()
  const overlay = useDeckOverlay()
  const [canopy, setCanopy] = useState<ReturnType<typeof canopyRenderer> | null>(null)
  const wanted = !hidden && trees && scene.site.lines.some((line) => line.supports?.canopy)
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
  const moving = useRef<readonly Vehicle[]>(vehicles)
  const push = useCallback(() => {
    if (!map) return
    overlay.current?.setProps({
      // deck.gl keeps a layer's buffers by its id, and drops the object of one it has hidden: hand it copies.
      layers: [...still.current.map((layer) => layer.clone({})), ...vehicleLayers(map, moving.current, map.getZoom())],
    })
  }, [map, overlay])
  useEffect(() => {
    if (!map || !isLoaded || hidden) return
    let drawn: { zoom: number; center: [number, number]; heights: string } | null = null
    let leaves: Layer | null = null
    const refresh = (event?: { type: string }) => {
      const zoom = map.getZoom()
      const { lng, lat } = map.getCenter()
      const bounds = map.getBounds()
      const near = wanted && canopy && zoom >= 14.5 && (!map.isMoving() || flying)
      const next = near ? canopy(event?.type === 'idle', flying) : zoom >= 14.5 ? leaves : null
      // Sizes follow the zoom as it goes. Panning only needs new models once the view has left most of the last one.
      const wide = Math.abs(bounds.getEast() - bounds.getWest())
      const grown = !drawn || Math.abs(zoom - drawn.zoom) > 0.004
      const moved =
        !drawn || Math.abs(lng - drawn.center[0]) > wide * 0.12 || Math.abs(lat - drawn.center[1]) > wide * 0.08
      // Terrain arrives after the camera stops, and `idle` says when: draw again then, but only if it changed.
      const heights = map.isMoving()
        ? (drawn?.heights ?? '')
        : [
            `${lng.toFixed(5)},${lat.toFixed(5)}`,
            ...[map.getCenter(), bounds.getNorthWest(), bounds.getSouthEast()].map((at) =>
              map.queryTerrainElevation(at)?.toFixed(1),
            ),
          ].join()
      if (!grown && !moved && heights === drawn?.heights && next === leaves) return
      drawn = { zoom, center: [lng, lat], heights }
      leaves = next
      still.current = [...(leaves ? [leaves] : []), ...staticLayers(map, scene, zoom)]
      push()
    }
    refresh()
    map.on('idle', refresh)
    map.on('move', refresh)
    map.on('moveend', refresh)
    return () => {
      map.off('idle', refresh)
      map.off('move', refresh)
      map.off('moveend', refresh)
    }
  }, [map, isLoaded, push, scene, wanted, canopy, flying, hidden])

  useEffect(() => {
    if (!isLoaded || hidden) {
      moving.current = vehicles
      return
    }
    // A mission elsewhere also updates the list. Avoid resubmitting every layer for an unchanged map.
    const previous = moving.current
    if (previous.length === vehicles.length && vehicles.every((item, i) => sameVehicle(previous[i], item))) return
    const from = new Map(previous.map((item) => [item.id, item]))
    const drives = vehicles.some((item) => {
      const last = from.get(item.id)
      const metres = last ? metresBetween(last.point, item.point) : 0
      return metres > 0.5 && metres < JUMP_METRES
    })
    if (!animate || !drives || document.hidden) {
      moving.current = vehicles
      push()
      return
    }
    const start = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      const share = Math.min(1, (now - start) / STEP_MS)
      moving.current = vehicles.map((item) => {
        const last = from.get(item.id)
        return last && metresBetween(last.point, item.point) < JUMP_METRES ? between(last, item, share) : item
      })
      push()
      if (share < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [isLoaded, vehicles, push, hidden, animate])
  return null
}
