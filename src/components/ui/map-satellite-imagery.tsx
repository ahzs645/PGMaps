import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { StyleSpecification } from 'maplibre-gl'

import { BasemapThumbnailLabel } from '@/components/ui/basemap-thumbnail'
import { MapLayersControl, useMap, type MapLayersBasemap, type MapLayersOverlay } from '@/components/ui/map'
import { MapRasterLayer } from '@/components/ui/map-layers'
import { OverTheEdge } from '@/components/ui/over-the-edge'
import { PLAIN_MAP_RASTER_TILES } from '@/lib/geo/basemapThumbnail'
import { IMAGERY_CHOICES, type BasemapWithTopo, type ImageryBasemap } from './imagery-basemap'

import { SATELLITE_TILES, SATELLITE_SOURCE, TOPO_SOURCE, TOPO_TILES } from '@/lib/geo/satellite'
export { SATELLITE_TILES, SATELLITE_ATTRIBUTION, TOPO_TILES } from '@/lib/geo/satellite'

export type { BasemapWithTopo, ImageryBasemap } from './imagery-basemap'

/**
 * Map and Satellite, for `MapBasemapControl`'s `choices`, shared so every page that offers
 * imagery names it the same. The page applies the choice by rendering `SatelliteImagery`.
 */
export const IMAGERY_BASEMAPS: ReadonlyArray<{ value: ImageryBasemap; label: ReactNode; description?: string }> =
  IMAGERY_CHOICES.map(({ value, name }) => ({
    value,
    label: <BasemapThumbnailLabel label={name} tiles={value === 'map' ? PLAIN_MAP_RASTER_TILES : SATELLITE_TILES[0]} />,
    description: value === 'satellite' ? 'Esri World Imagery' : undefined,
  }))

/** Esri's topographic map, for a choice that offers it after Map and Satellite. The page renders `TopoImagery`. */
export const TOPO_BASEMAP: { value: 'topo'; label: ReactNode; name: string; description?: string } = {
  value: 'topo',
  name: 'Topographic',
  label: <BasemapThumbnailLabel label="Topographic" tiles={TOPO_TILES[0]} />,
  description: 'Esri World Topographic Map',
}

/** Map, Satellite and Topographic, for a map that offers relief and contours as well as imagery. */
export const TOPO_BASEMAPS: ReadonlyArray<{
  value: BasemapWithTopo
  label: ReactNode
  name?: string
  description?: string
}> = [...IMAGERY_BASEMAPS, TOPO_BASEMAP]

/**
 * A basemap choice that also offers no basemap: a plain background that follows the theme,
 * to look at a page's own data alone.
 */
export type BasemapChoice = ImageryBasemap | 'none'

export const PLAIN_BASEMAP: MapLayersBasemap<'none'> = {
  value: 'none',
  label: (
    <span className="flex items-center gap-2">
      <span className="h-7 w-10 shrink-0 rounded-sm border border-border bg-muted" aria-hidden="true" />
      None
    </span>
  ),
  description: 'A plain background, to see your data alone',
}

/** Map, Satellite and None, for a map whose own layers come back after a style change. */
export const BASEMAP_CHOICES: ReadonlyArray<MapLayersBasemap<BasemapChoice>> = [...IMAGERY_BASEMAPS, PLAIN_BASEMAP]

const plainStyle = (colour: string): StyleSpecification => ({
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': colour } }],
})
const PLAIN_STYLES = { light: plainStyle('#f1f5f9'), dark: plainStyle('#0f172a') }

/**
 * The map's `styles` for a choice. Map and Satellite keep the app's own light and dark map
 * (`undefined`): imagery is a layer on it (`SatelliteImagery`), so moving between the two keeps
 * the style and every layer on it. None is a plain background in each theme, which replaces the
 * style: offer it only on a map whose layers come back after a style load, as the toolkit's
 * layer components do and a page's own `addLayer` calls do not unless it adds them again. A map
 * that cannot take a style change draws None its own way instead, as the road plan covers its
 * basemap with a background layer (`PLANE_BACKGROUND`).
 */
export function basemapStyles(choice: BasemapChoice) {
  return choice === 'none' ? PLAIN_STYLES : undefined
}

/**
 * The basemap picker for a map's `MapControls`: the Basemap button with `choices` (pass
 * `BASEMAP_CHOICES`, `IMAGERY_BASEMAPS` where None is not offered, or `TOPO_BASEMAPS` with Topographic) and any `overlays` the
 * page lists under them. The page keeps the choice, gives the map `basemapStyles(value)` and
 * renders `<SatelliteImagery visible={value === 'satellite'} />`.
 */
export function MapBasemapControl<T extends BasemapChoice | BasemapWithTopo>({
  value,
  onChange,
  choices,
  overlays,
  label = 'Basemap',
  children,
}: {
  value: T
  onChange: (value: T) => void
  choices: ReadonlyArray<MapLayersBasemap<T>>
  overlays?: ReadonlyArray<MapLayersOverlay>
  label?: string
  /** Anything the layers need chosen, under the lists. */
  children?: React.ReactNode
}) {
  return (
    <div
      // A press on a choice's words would give the focus to the map behind, which closes the panel
      // before a second layer can be ticked. The press still ticks the box.
      onMouseDown={(event) => {
        if ((event.target as Element).closest('label') && !(event.target instanceof HTMLInputElement))
          event.preventDefault()
      }}
    >
      <MapLayersControl label={label} basemaps={choices} basemap={value} onBasemapChange={onChange} overlays={overlays}>
        {children}
        <OverTheEdge />
      </MapLayersControl>
    </div>
  )
}

/**
 * The basemap choice, kept in this browser under `storageKey` so the page opens on it again.
 * Storage that is unavailable leaves the choice for this session.
 */
export function useStoredImageryBasemap(storageKey: string): [ImageryBasemap, (value: ImageryBasemap) => void] {
  const [basemap, setBasemap] = useState<ImageryBasemap>(() => {
    try {
      return localStorage.getItem(storageKey) === 'satellite' ? 'satellite' : 'map'
    } catch {
      return 'map'
    }
  })
  const choose = useCallback(
    (value: ImageryBasemap) => {
      setBasemap(value)
      try {
        localStorage.setItem(storageKey, value)
      } catch {
        /* The choice still holds for this session. */
      }
    },
    [storageKey],
  )
  return [basemap, choose]
}

/**
 * Satellite imagery under everything the page draws, the way a planner's
 * Google Earth screenshot drapes the photo over the hills. Used by the
 * forestry visual-quality maps and the road-design plan.
 *
 * It goes in as a layer, not as a new `styles` object: a style swap calls
 * `setStyle`, which would drop the 3D timber layer the road view mounts. It
 * sits just below the basemap's first label layer, so labels stay readable and
 * every data layer added after the style (blocks, landforms, samples, roads)
 * stays on top whatever order they mounted in. `beforeId` names a layer of the
 * page's own to go under instead, when it has one (the LiDAR maps' imagery anchor).
 */
export function SatelliteImagery({ visible, beforeId }: { visible: boolean; beforeId?: string }) {
  const { map, isLoaded } = useMap()
  const [anchor, setAnchor] = useState<{ id: string | undefined; version: number } | null>(null)
  useEffect(() => {
    if (!map || !isLoaded) return
    let version = 0
    const find = () => {
      const layers = map.getStyle()?.layers ?? []
      version += 1
      // A page's own place for imagery (an anchor layer it keeps), else under the first label.
      const own = beforeId && layers.some((layer) => layer.id === beforeId) ? beforeId : undefined
      setAnchor({ id: own ?? layers.find((layer) => layer.type === 'symbol')?.id, version })
    }
    find()
    map.on('style.load', find)
    return () => {
      map.off('style.load', find)
    }
  }, [map, isLoaded, beforeId])
  if (!anchor || !visible) return null
  return (
    <MapRasterLayer
      key={anchor.version}
      tiles={SATELLITE_TILES}
      tileSize={SATELLITE_SOURCE.tileSize}
      // Rural BC has no Esri imagery at z19: the service answers with a grey
      // "Map data not yet available" tile, which the eye-level camera requests
      // right underfoot. z18 has real imagery (checked at Bear Lake), and
      // MapLibre stretches it beyond.
      maxZoom={SATELLITE_SOURCE.maxzoom}
      attribution={SATELLITE_SOURCE.attribution}
      beforeId={anchor.id}
      addOnStyleLoad
    />
  )
}

/**
 * Esri's topographic map, the Topographic choice (`TOPO_BASEMAP`). Its names and roads are drawn into the tiles, so
 * unlike `SatelliteImagery` it covers the vector map, labels and all, and every layer of the page's own must draw
 * above it. On a map whose layers keep their order through `layerOrder`, give it a slot below them (the air
 * dashboard and BCTS sales maps pass `layerOrder={0}`). On one whose layers have no order, render it before them and
 * keep it mounted, switched by `visible`: it is added first, on each style load too, so they draw above it (the
 * Nechako portal map).
 */
export function TopoImagery({ visible, layerOrder }: { visible: boolean; layerOrder?: number }) {
  return (
    <MapRasterLayer
      tiles={TOPO_TILES}
      tileSize={TOPO_SOURCE.tileSize}
      maxZoom={TOPO_SOURCE.maxzoom}
      attribution={TOPO_SOURCE.attribution}
      visible={visible}
      layerOrder={layerOrder}
    />
  )
}
