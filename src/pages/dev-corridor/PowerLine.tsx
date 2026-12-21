import { useEffect, useState } from 'react'
import type { canopyRenderer } from './vegetation'
import type { prepareTower } from './mapTower'
import { LineLayer } from '@deck.gl/layers'
import { useDeckOverlay } from '@/components/ui/map-deck'
import { useMap } from '@/components/ui/map'
import { MapLineLayer } from '@/components/ui/map-layers'
import { useLine, gapMarkers, study, type Beam } from './transmission'

export interface LineSelection {
  clearance: boolean
  tower: number | null
  inspect: (index: number) => void
}

export function PowerLine({
  hour,
  tower,
  inspect,
  tilted,
  clearance,
  moving = false,
  vegetation = false,
  showLine = true,
}: { hour: number; tilted: boolean; moving?: boolean; vegetation?: boolean; showLine?: boolean } & LineSelection) {
  const { id, path, states, centreline, nearestSupport, supports, lineModel, pg } = useLine()
  const { map, isLoaded } = useMap()
  const overlay = useDeckOverlay()
  const [canopy, setCanopy] = useState<ReturnType<typeof canopyRenderer> | null>(null)
  useEffect(() => {
    if (!map || !pg || !vegetation || !tilted) return
    let current = true
    import('./vegetation')
      .then(({ canopyRenderer }) => {
        if (current) setCanopy(() => canopyRenderer(map))
      })
      .catch((error) => console.warn('Canopy unavailable', error))
    return () => {
      current = false
    }
  }, [map, pg, vegetation, tilted])
  const [solid, setSolid] = useState<ReturnType<typeof prepareTower> | null>(null)
  useEffect(() => {
    if (tower === null || !tilted) return
    let current = true
    import('./mapTower')
      .then(({ prepareTower }) => {
        if (current) setSolid(prepareTower(path, tower))
      })
      .catch((error) => console.warn('Using line geometry for this support', error))
    return () => {
      current = false
    }
  }, [tower, tilted, path])
  const { risks, lines } = states[hour * 4]
  useEffect(() => {
    const deck = overlay.current
    if (!deck || !map || !isLoaded) return
    if (!tilted) {
      deck.setProps({ layers: [] })
      return
    }
    let lastZoom = 0
    let heights: (number | null)[] = []
    let previousTrees = null as ReturnType<ReturnType<typeof canopyRenderer>>
    const refresh = (event?: { type: string }) => {
      const zoom = Math.round(map.getZoom() * 4) / 4
      if (map.isMoving() && zoom === lastZoom) return
      // At close zoom a single structure can fill much of the frame. Cull
      // distant towers before sampling the DEM or uploading their bracing.
      const bounds = map.getBounds()
      const ground = supports.map((p) => {
        if (
          zoom >= 13 &&
          (p[0] < bounds.getWest() - 0.02 ||
            p[0] > bounds.getEast() + 0.02 ||
            p[1] < bounds.getSouth() - 0.012 ||
            p[1] > bounds.getNorth() + 0.012)
        )
          return null
        return map.queryTerrainElevation(p) ?? null
      })
      const trees = vegetation && canopy && zoom >= 14.5 ? canopy(event?.type === 'idle', moving) : null
      if (trees === previousTrees && zoom === lastZoom && ground.every((v, i) => v === heights[i])) return
      previousTrees = trees
      heights = ground
      lastZoom = zoom
      // deck.gl finalizes a hidden layer. Reuse the cached data and mesh,
      // but give the overlay a fresh layer when toggling or zooming back in.
      const canopyLayers = trees ? [trees.clone({})] : []
      if (!showLine) {
        deck.setProps({ layers: canopyLayers })
        return
      }
      const elevation = tower !== null ? ground[tower] : null
      const model = zoom >= 16.5 && solid && solid.index === tower && elevation != null ? solid.layer(elevation) : null
      deck.setProps({
        layers: [
          ...canopyLayers,
          ...(model ? [model] : []),
          new LineLayer<Beam>({
            id: id + '-conductors',
            data: lineModel(ground, zoom, tower, risks, !!model),
            getSourcePosition: (d) => d.a,
            getTargetPosition: (d) => d.b,
            getWidth: (d) => d.width,
            getColor: (d) => d.tint,
            pickable: true,
            onClick: ({ object }) => {
              if (object) inspect(object.index)
            },
          }),
          ...(pg && clearance && tower !== null && study.spans[tower] && zoom >= 13.5
            ? [
                new LineLayer<Beam>({
                  id: 'canopy-gaps',
                  data: gapMarkers(tower, ground),
                  getSourcePosition: (d) => d.a,
                  getTargetPosition: (d) => d.b,
                  getColor: (d) => d.tint,
                  getWidth: (d) => d.width,
                }),
              ]
            : []),
        ],
      })
    }
    refresh()
    map.on('idle', refresh)
    map.on('zoom', refresh)
    map.on('moveend', refresh)
    return () => {
      map.off('idle', refresh)
      map.off('zoom', refresh)
      map.off('moveend', refresh)
    }
  }, [
    map,
    isLoaded,
    tilted,
    inspect,
    overlay,
    risks,
    tower,
    pg,
    clearance,
    id,
    lineModel,
    supports,
    solid,
    vegetation,
    canopy,
    showLine,
    moving,
  ])
  if (!showLine) return null
  return (
    <>
      <MapLineLayer
        sourceKey={id}
        data={centreline}
        color="#ffe18c"
        width={14}
        opacity={tower === null ? 0.08 : 0.015}
        onFeatureClick={(_, e) => {
          if (e.lngLat) inspect(nearestSupport(e.lngLat))
        }}
      />
      <MapLineLayer
        sourceKey={id}
        data={centreline}
        color="#fff1bf"
        width={tilted ? 1 : 2.4}
        opacity={tilted ? 0.23 : 0.95}
        interactive={false}
      />
      {!tilted && (
        <MapLineLayer
          sourceKey={id + '-alerts'}
          data={lines}
          color={['get', 'color']}
          width={4}
          opacity={1}
          interactive={false}
        />
      )}
    </>
  )
}
