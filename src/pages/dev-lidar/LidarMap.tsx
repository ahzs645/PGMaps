import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Map as MapLibreMap, MapOptions } from 'maplibre-gl'
import type { LidarControl } from 'maplibre-gl-lidar'
import { captureMapImage } from '@pgmaps/geo-toolkit/map/map-capture'
import { ImageDown } from 'lucide-react'
import { Map as ToolkitMap, MapControls, MapScaleBar, useMap, type MapLayersOverlay } from '@/components/ui/map'
import { MapTerrain, type MapTerrainProps } from '@/components/ui/map-layers'
import { MapFloatingPanel } from '@/components/ui/map-overlays'
import { RegionalTerrain } from '@/components/ui/map-regional-relief'
import {
  BASEMAP_CHOICES,
  basemapStyles,
  MapBasemapControl,
  SatelliteImagery,
} from '@/components/ui/map-satellite-imagery'
import { MAX_DEM_ZOOM, TERRAIN_ATTRIBUTION, TERRARIUM_TILE_URL } from '@/lib/forestry/terrain/terrain'
import { applyBasemapLabels, IMAGERY_ANCHOR, installLidarAnchors, RELIEF_ANCHOR, type Basemap } from './basemaps'
import { useLidarFrame } from './lidarFrame'

const MAX_PITCH = 75

/**
 * The point cloud's frame, for a saved image. Its deck.gl canvas clears between frames and
 * reads back blank later, so the copy happens inside deck's own after-render callback.
 * maplibre-gl-lidar keeps deck private; if it moves, the image is the map without the cloud.
 */
export function pointCloudFrame(control: LidarControl | null) {
  const overlay = control?.getDeckOverlay() as unknown as { _overlay?: { _deck?: DeckFrame } } | undefined
  const deck = overlay?._overlay?._deck
  if (!deck) return Promise.resolve<HTMLCanvasElement[]>([])
  return new Promise<HTMLCanvasElement[]>((resolve) => {
    const previous = deck.props.onAfterRender
    const finish = (frames: HTMLCanvasElement[]) => {
      window.clearTimeout(timeout)
      deck.setProps({ onAfterRender: previous })
      resolve(frames)
    }
    const timeout = window.setTimeout(() => finish([]), 2000)
    deck.setProps({
      onAfterRender: (context) => {
        previous?.(context)
        const canvas = deck.getCanvas()
        const copy = document.createElement('canvas')
        copy.width = canvas?.width ?? 0
        copy.height = canvas?.height ?? 0
        if (canvas) copy.getContext('2d')?.drawImage(canvas, 0, 0)
        finish(canvas ? [copy] : [])
      },
    })
    deck.redraw('map image')
  })
}

interface DeckFrame {
  props: { onAfterRender?: (context: unknown) => void }
  setProps(props: { onAfterRender?: (context: unknown) => void }): void
  redraw(reason: string): void
  getCanvas(): HTMLCanvasElement | null
}

const REGIONAL_DEM: MapTerrainProps['dem'] = {
  tiles: [TERRARIUM_TILE_URL],
  encoding: 'terrarium',
  maxZoom: MAX_DEM_ZOOM,
  attribution: TERRAIN_ATTRIBUTION,
}

/**
 * Relief around the survey, over the imagery and under the LiDAR layers. `reliefOnly` keeps it from
 * touching the map's 3D terrain, which `LidarTerrain` owns.
 */
export function RegionalHillshade() {
  return (
    <MapTerrain id="lidar-regional" dem={REGIONAL_DEM} reliefOnly beforeId={RELIEF_ANCHOR} hillshadeIntensity={0.35} />
  )
}

/**
 * The shared basemap picker (`MapBasemapControl`), fed from the LiDAR workspace, which keeps the
 * choice for every tool. Outside the workspace it shows nothing.
 */
export function LidarBasemapControl({ overlays }: { overlays?: ReadonlyArray<MapLayersOverlay> }) {
  const frame = useLidarFrame()
  if (!frame) return null
  return (
    <MapBasemapControl
      choices={BASEMAP_CHOICES}
      value={frame.basemap}
      onChange={frame.setBasemap}
      overlays={[
        ...(overlays ?? []),
        {
          id: 'terrain3d',
          label: '3D terrain',
          description: 'Light regional terrain (about 20 m), on every LiDAR map',
          checked: frame.terrain3d,
          onCheckedChange: frame.setTerrain3d,
        },
      ]}
    />
  )
}

/**
 * The workspace's 3D terrain choice on this map: the app's light regional terrain
 * (`RegionalTerrain`), the one 3D terrain every LiDAR map uses. Turned on over a flat view, it
 * tilts the map so the relief shows. Outside the workspace it draws nothing.
 */
export function LidarTerrain() {
  const frame = useLidarFrame()
  const { map, isLoaded } = useMap()
  const on = !!frame?.terrain3d
  useEffect(() => {
    if (on && map && isLoaded && map.getPitch() < 20) map.easeTo({ pitch: 55, duration: 600 })
  }, [on, map, isLoaded])
  return on ? <RegionalTerrain id="lidar-3d" /> : null
}

/** Saves what the map shows; `overlays` adds a point cloud drawn on a separate canvas. */
function SaveMapImage({ overlays }: { overlays?: () => Promise<CanvasImageSource[]> }) {
  const { map, isLoaded } = useMap()
  const [saving, setSaving] = useState(false)
  if (!map || !isLoaded) return null
  const save = async () => {
    setSaving(true)
    try {
      const blob = await captureMapImage(map, { overlays })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = 'lidar-map.png'
      link.click()
      URL.revokeObjectURL(link.href)
    } finally {
      setSaving(false)
    }
  }
  return (
    // One more group in the map's control stack, drawn as the toolkit draws its own.
    <div className="flex flex-col overflow-hidden rounded-md border border-border bg-background shadow-sm">
      <button
        type="button"
        className="flex size-11 items-center justify-center transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50 dark:hover:bg-accent/40 workspace-desktop:size-8 touch:!size-11"
        aria-label="Save map image"
        title="Save map image"
        disabled={saving}
        onClick={() => void save()}
      >
        <ImageDown className="size-4" aria-hidden="true" />
      </button>
    </div>
  )
}

/**
 * The app's map for LiDAR work: the same basemaps as every other map, following the theme, with
 * the basemap picker in its control stack.
 *
 * A theme or basemap change replaces the map's style, and the new style holds none of the layers
 * a page added itself. On the first load and after every such change this map puts its anchors
 * back (`installLidarAnchors`) and calls `onStyleReady`,
 * where a page adds its sources and layers again (each add checking what is already there) and
 * reapplies their state. Custom layers (deck.gl meshes and points) are not part of a style and
 * survive the change. Layers go under `LABEL_ANCHOR`; the imagery and relief have their own anchors.
 */
/** The look the map status bar has, for every chip stacked above it. */
export const MAP_CHIP = 'rounded-md border border-border bg-background/85 shadow-sm backdrop-blur'

export function LidarMap({
  basemap,
  labels = true,
  overlays,
  label,
  onMapCreate,
  onStyleReady,
  onCreateError,
  children,
  saveImage = false,
  imageOverlays,
  status,
  ...options
}: {
  basemap: Basemap
  /** Draw the basemap's labels. */
  labels?: boolean
  /** Extra switches for the map's Basemap panel. */
  overlays?: ReadonlyArray<MapLayersOverlay>
  label?: string
  onMapCreate: (map: MapLibreMap) => void | (() => void)
  /** Runs on the first load and after every style change, to add the page's layers again. */
  onStyleReady?: (map: MapLibreMap) => void
  onCreateError: (error: unknown) => void
  children?: ReactNode
  saveImage?: boolean
  /** Frames of anything drawn outside the map's canvas, for a saved image to include. */
  imageOverlays?: () => Promise<CanvasImageSource[]>
  /** A one-line note on what the map draws, stacked under the scale bar above the status bar. */
  status?: ReactNode
} & Pick<MapOptions, 'bounds' | 'fitBoundsOptions' | 'center' | 'zoom' | 'bearing' | 'pitch'>) {
  const latest = useRef({ onStyleReady, labels })
  useLayoutEffect(() => {
    latest.current = { onStyleReady, labels }
  })
  const mapRef = useRef<MapLibreMap | null>(null)
  const [styleLoads, setStyleLoads] = useState(0)

  const create = (map: MapLibreMap) => {
    mapRef.current = map
    let loaded = false
    const ready = () => {
      installLidarAnchors(map)
      applyBasemapLabels(map, latest.current.labels, true)
      latest.current.onStyleReady?.(map)
      setStyleLoads((count) => count + 1)
    }
    // The first style.load comes before `load`, which a page's own `load` setup waits for.
    const onLoad = () => {
      loaded = true
      ready()
    }
    const onStyleLoad = () => {
      if (loaded) ready()
    }
    map.on('load', onLoad)
    map.on('style.load', onStyleLoad)
    const cleanup = onMapCreate(map)
    return () => {
      map.off('load', onLoad)
      map.off('style.load', onStyleLoad)
      mapRef.current = null
      cleanup?.()
    }
  }

  useEffect(() => {
    if (styleLoads && mapRef.current) applyBasemapLabels(mapRef.current, labels)
  }, [labels, styleLoads])

  return (
    <ToolkitMap
      {...options}
      className="absolute inset-0"
      styles={basemapStyles(basemap)}
      maxPitch={MAX_PITCH}
      renderWorldCopies
      showLoadingOverlay={false}
      controls={
        <MapControls position="top-right" showZoom showCompass draggableCompass showFullscreen>
          <LidarBasemapControl overlays={overlays} />
          {saveImage && <SaveMapImage overlays={imageOverlays} />}
        </MapControls>
      }
      containerProps={{ 'aria-label': label }}
      onMapCreate={create}
      onCreateError={onCreateError}
    >
      {/*
        One stack above the status bar, on its left edge and in its look: the scale bar (never
        hidden, as MapLibre's scale control stayed on at any pitch) and the page's status note.
      */}
      <MapFloatingPanel
        position="bottom-left"
        reserveLegendSpace={false}
        className="pointer-events-none left-2.5 flex max-w-[calc(100%-1.25rem)] flex-col items-start gap-2 md:max-w-[calc(100%-17rem)]"
      >
        <MapScaleBar hideAbovePitch={MAX_PITCH} className={`static ${MAP_CHIP}`} />
        {status}
      </MapFloatingPanel>
      {/* Under the relief and the LiDAR layers: the anchor is put back on every style load. */}
      <SatelliteImagery visible={basemap === 'satellite'} beforeId={IMAGERY_ANCHOR} />
      <LidarTerrain />
      {children}
    </ToolkitMap>
  )
}
