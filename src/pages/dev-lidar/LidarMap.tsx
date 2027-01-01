import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Map as MapLibreMap, MapOptions } from 'maplibre-gl'
import type { LidarControl } from 'maplibre-gl-lidar'
import type { GalleryLayer } from '@/lib/layerGallery/types'
import { captureMapImage } from '@pgmaps/geo-toolkit/map/map-capture'
import { PanelPortalProvider } from '@pgmaps/geo-toolkit/ui/panel-portal'
import { Compass, Ellipsis, ImageDown, Layers, Layers3, Maximize, Minus, Mountain, Plus } from 'lucide-react'
import { useElementSize } from '@/hooks/useElementSize'
import { useSizeFold } from '@/hooks/useSizeFold'
import { keepAttributionFolded } from '@/components/ui/map-attribution'
import { ActionMenu } from '@/components/ui/action-menu'
import {
  GalleryLayerGroup,
  galleryLayerSwitches,
  type GalleryLayersEntry,
} from '@/components/layer-gallery/GalleryLayerGroup'
import { GalleryMapLayers, type GalleryAnchor } from '@/components/layer-gallery/GalleryMapLayers'
import { LayerGalleryDialog } from '@/components/layer-gallery/LayerGalleryDialog'
import { useGalleryIdentify } from '@/components/layer-gallery/useGalleryIdentify'
import {
  BaseMapGroup,
  LayerSwitchGroup,
  type BasemapChoice,
  type MapLayerSwitch,
} from '@/components/map-layers/LayerTree'
import { MapLayersPane } from '@/components/map-layers/MapLayersPane'
import { firstSymbolLayerId } from '@/lib/layerGallery/order'
import { Map as ToolkitMap, MapControls, MapScaleBar, useMap, type MapLayersOverlay } from '@/components/ui/map'
import { MapTerrain, type MapTerrainProps } from '@/components/ui/map-layers'
import { CarriedWithMap } from '@/components/ui/map-carried'
import { MapControlButton } from '@/components/ui/map-control-button'
import { MAP_CHROME_SURFACE } from '@/components/ui/map-overlay'
import { MapFloatingPanel } from '@/components/ui/map-overlays'
import { RegionalTerrain } from '@/components/ui/map-regional-relief'
import {
  basemapStyles,
  IMAGERY_BASEMAPS,
  SatelliteImagery,
  type ImageryBasemap,
} from '@/components/ui/map-satellite-imagery'
import { MAX_DEM_ZOOM, TERRAIN_ATTRIBUTION, TERRARIUM_TILE_URL } from '@/lib/forestry/terrain/terrain'
import {
  applyBasemapLabels,
  IMAGERY_ANCHOR,
  installLidarAnchors,
  LABEL_ANCHOR,
  RELIEF_ANCHOR,
  type Basemap,
} from './basemaps'
import {
  useLidarBasemap,
  useLidarFrame,
  useLidarLastShownBasemap,
  useLidarLayersPaneOpen,
  useLidarTerrain3d,
  useLidarTerrain3dOn,
} from './lidarFrame'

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

/** Gallery layers on a LiDAR map carry this prefix (`lidar-gallery-vri`, and its hand-off's `-handoff`). */
export const LIDAR_GALLERY_PREFIX = 'lidar-gallery-'

/**
 * Gallery layers sit over the imagery and the regional relief and under every LiDAR product: directly under the first
 * layer above `RELIEF_ANCHOR` that is not one of theirs. A map without the anchors (the coverage and tile maps) takes
 * them under its first label.
 */
export const lidarGalleryAnchor: GalleryAnchor = (layers) => {
  const relief = layers.findIndex((layer) => layer.id === RELIEF_ANCHOR)
  if (relief < 0) return firstSymbolLayerId(layers)
  return layers.slice(relief + 1).find((layer) => !layer.id.startsWith(LIDAR_GALLERY_PREFIX))?.id
}

/** Why *What's here?* is off on the LiDAR maps: their clicks pick tiles, trees and samples. */
const LIDAR_IDENTIFY_OFF = 'The LiDAR tools keep the map’s clicks for their own picks (tiles, trees, samples).'

const NO_GALLERY: GalleryLayersEntry['state']['entries'] = []

/**
 * What the LiDAR maps take from the gallery: tiles only. The LiDAR control and
 * the 3D Tiles overlay share the application's deck.gl and luma.gl runtime.
 */
export const lidarDrawsGalleryLayer = (layer: GalleryLayer) => layer.access.kind !== 'categorical-blocks'

/**
 * The workspace's gallery layers on this map. `LidarLayersPane` draws them on the map it sits on; a map without the
 * pane (a side-by-side panel) renders this to draw them too. *What's here?* is off on these maps, so picks go nowhere.
 */
export function LidarGalleryLayers() {
  const frame = useLidarFrame()
  if (!frame) return null
  return (
    <GalleryMapLayers
      entries={frame.gallery.entries.filter((entry) => lidarDrawsGalleryLayer(entry.layer))}
      prefix={LIDAR_GALLERY_PREFIX}
      anchor={lidarGalleryAnchor}
      onPick={ignorePick}
    />
  )
}
const ignorePick = () => undefined

/** A page's own group in the Layers pane, above the ones every LiDAR map has. */
export interface LidarLayerGroup {
  name: string
  title?: string
  icon: ReactNode
  layers: readonly MapLayerSwitch[]
}

function useLayersButton() {
  const { map } = useMap()
  const [open, setOpen] = useLidarLayersPaneOpen()
  function toggle() {
    // The shared Layers pane lives outside the fullscreen map element.
    if (document.fullscreenElement === map?.getContainer()) void document.exitFullscreen()
    setOpen(!open)
  }
  return { open, toggle }
}

/**
 * The LiDAR maps' Layers button, in the map's control stack: opens and closes the workspace's Layers pane
 * (`LidarLayersPane`, a child of the same map). The two are apart because the map unmounts its controls while a new
 * style loads, and hiding or changing the basemap, or the theme, loads one: a pane inside the controls closed, and
 * then blinked out and took the focus with it. Outside the workspace it shows nothing.
 */
export function LidarLayersControl() {
  const frame = useLidarFrame()
  const { open, toggle } = useLayersButton()
  if (!frame) return null
  return (
    <MapControlButton label="Layers" pressed={open} testId="lidar-map-layers-button" onClick={toggle}>
      <Layers className="size-4" aria-hidden="true" />
    </MapControlButton>
  )
}

/** Keep a single full-size touch target on small comparison maps. */
function PaneTools({ label }: { label?: string }) {
  const { map } = useMap()
  const frame = useLidarFrame()
  const { open, toggle } = useLayersButton()
  if (!map) return null
  const container = map.getContainer()
  const zoom = (step: number) => map.zoomTo(map.getZoom() + step, { duration: 250 })
  return (
    <ActionMenu
      label={'Map tools · ' + (label ?? 'LiDAR')}
      trigger={<Ellipsis className="size-4" />}
      triggerClassName="flex items-center justify-center rounded-md border bg-background shadow-sm hover:bg-accent"
      items={[
        { id: 'in', label: 'Zoom in', icon: <Plus className="size-4" />, keepOpen: true, onSelect: () => zoom(1) },
        { id: 'out', label: 'Zoom out', icon: <Minus className="size-4" />, keepOpen: true, onSelect: () => zoom(-1) },
        {
          id: 'north',
          label: 'Reset bearing to north',
          icon: <Compass className="size-4" />,
          onSelect: () => map.resetNorthPitch(),
        },
        document.fullscreenEnabled && {
          id: 'full',
          label: document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen',
          icon: <Maximize className="size-4" />,
          onSelect: () => void (document.fullscreenElement ? document.exitFullscreen() : container.requestFullscreen()),
        },
        !!frame && {
          id: 'layers',
          label: 'Layers',
          checked: open,
          icon: <Layers className="size-4" />,
          onSelect: toggle,
        },
      ]}
    />
  )
}

/**
 * The LiDAR maps' Layers pane: the shared `MapLayersPane` (docs/shared-ui.md, **Layers lists**) beside the map, open
 * while the workspace's `layersPaneOpenAtom` says, fed from the workspace's choices so every tool's map follows them:
 * the basemap (Map, Satellite, or hidden to a plain background), the map's own `overlays`, the gallery's reference
 * layers (drawn here too, `GalleryMapLayers`) and 3D terrain, which *Hide all* leaves alone. A child of the map, never
 * of its controls (`LidarLayersControl`). Outside the workspace it shows nothing.
 */
export function LidarLayersPane({
  overlays,
  groups = [],
}: {
  overlays?: ReadonlyArray<MapLayersOverlay>
  groups?: ReadonlyArray<LidarLayerGroup>
}) {
  const frame = useLidarFrame()
  const [shownBasemap, setBasemap] = useLidarBasemap()
  const [terrain3d, setTerrain3d] = useLidarTerrain3d()
  const { map } = useMap()
  const [open, setOpen] = useLidarLayersPaneOpen()
  const [galleryOpen, setGalleryOpen] = useState(false)
  const identify = useGalleryIdentify(frame?.gallery.entries ?? NO_GALLERY)
  // The basemap hidden is *None*; showing it again goes back to the one last shown.
  const lastShown = useLidarLastShownBasemap()
  // A pick in *Change* shows the basemap it picks, which the row asks for right after the pick.
  const picked = useRef<ImageryBasemap | null>(null)
  if (!frame) return null
  const basemap: BasemapChoice = {
    value: shownBasemap === 'none' ? lastShown : shownBasemap,
    options: IMAGERY_BASEMAPS,
    onChange: (value) => {
      picked.current = value as ImageryBasemap
      setBasemap(value as ImageryBasemap)
    },
    shown: shownBasemap !== 'none',
    onShownChange: (shown) => {
      const choice = picked.current
      picked.current = null
      if (!shown) setBasemap('none')
      else if (!choice && shownBasemap === 'none') setBasemap(lastShown)
    },
  }
  const mapLayers: MapLayerSwitch[] = (overlays ?? []).map((overlay) => ({
    key: overlay.id,
    name: typeof overlay.label === 'string' ? overlay.label : overlay.id,
    description: typeof overlay.description === 'string' ? overlay.description : '',
    visible: overlay.checked,
    unavailable: overlay.disabled
      ? shownBasemap === 'none'
        ? 'Not drawn while the basemap is hidden'
        : 'Not available on this map now'
      : undefined,
    onVisibleChange: overlay.onCheckedChange,
  }))
  const terrain: MapLayerSwitch = {
    key: 'terrain3d',
    name: '3D terrain',
    description: 'Light regional terrain (about 20 m), on every LiDAR map',
    visible: terrain3d,
    onVisibleChange: setTerrain3d,
  }
  const gallery: GalleryLayersEntry = {
    state: frame.gallery,
    identify,
    identifyDisabled: LIDAR_IDENTIFY_OFF,
    map,
    onBrowse: () => setGalleryOpen(true),
  }
  return (
    <>
      <LidarGalleryLayers />
      {open && (
        <MapLayersPane
          onClose={() => setOpen(false)}
          label="LiDAR map layers"
          overlays={[...groups.flatMap((group) => group.layers), ...mapLayers, ...galleryLayerSwitches(gallery)]}
          basemap={basemap}
          testId="lidar-map-layers"
        >
          {groups.map((group) => (
            <LayerSwitchGroup key={group.name} {...group} />
          ))}
          <LayerSwitchGroup
            name="Map"
            title="Drawn on every LiDAR map"
            icon={<Layers3 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
            layers={mapLayers}
          />
          <GalleryLayerGroup
            gallery={gallery}
            title="Reference layers from the layer gallery, drawn over the imagery and relief and under the LiDAR layers"
            testId="lidar-gallery-layers"
            addTestId="lidar-gallery-add"
          />
          <LayerSwitchGroup
            name="Terrain"
            title="3D terrain is its own choice: Hide all leaves it as it is"
            icon={<Mountain className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
            layers={[terrain]}
          />
          <BaseMapGroup basemap={basemap} />
        </MapLayersPane>
      )}
      <LayerGalleryDialog
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        gallery={frame.gallery}
        offers={lidarDrawsGalleryLayer}
      />
    </>
  )
}

/**
 * The workspace's 3D terrain choice on this map: the app's light regional terrain
 * (`RegionalTerrain`), the one 3D terrain every LiDAR map uses. Turned on over a flat view, it
 * tilts the map so the relief shows. Outside the workspace it draws nothing.
 */
export function LidarTerrain() {
  const on = useLidarTerrain3dOn()
  const { map, isLoaded } = useMap()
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
    <MapControlButton label="Save map image" disabled={saving} onClick={() => void save()}>
      <ImageDown className="size-4" aria-hidden="true" />
    </MapControlButton>
  )
}

/**
 * The app's map for LiDAR work: the same basemaps as every other map, following the theme, with
 * its Layers in its control stack.
 *
 * A theme or basemap change replaces the map's style, and the new style holds none of the layers
 * a page added itself. On the first load and after every such change this map puts its anchors
 * back (`installLidarAnchors`) and calls `onStyleReady`,
 * where a page adds its sources and layers again (each add checking what is already there) and
 * reapplies their state. Custom layers (deck.gl meshes and points) are not part of a style and
 * survive the change. Layers go under `LABEL_ANCHOR`; the imagery and relief have their own anchors.
 */
/** The look the map status bar has, for every chip stacked above it. */
export const MAP_CHIP = MAP_CHROME_SURFACE.control

/** A single map owns its layers. Linked maps share the primary map's Layers pane. */
export type LidarPane = 'single' | 'primary' | 'secondary'

export function LidarMap({
  basemap,
  pane,
  labels = true,
  overlays,
  layerGroups,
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
  /** Comparison panes share a single Layers pane and already clear the outer toolbar and sheet. */
  pane?: LidarPane
  /** Draw the basemap's labels. */
  labels?: boolean
  /** Extra switches for the map's Layers pane. */
  overlays?: ReadonlyArray<MapLayersOverlay>
  /** The page's own groups for the Layers pane. */
  layerGroups?: ReadonlyArray<LidarLayerGroup>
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
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const { width, height } = useElementSize(container)
  const folded = useSizeFold(Math.min(width, height * 1.3), { foldBelow: 440, unfoldFrom: 465 }, true)
  const compact = !!pane && folded
  useEffect(() => {
    if (!container) return
    const release = keepAttributionFolded(container)
    const changed = () => setFullscreen(document.fullscreenElement === container)
    container.addEventListener('fullscreenchange', changed)
    return () => {
      release()
      container.removeEventListener('fullscreenchange', changed)
    }
  }, [container])

  const create = (map: MapLibreMap) => {
    mapRef.current = map
    if (pane) setContainer(map.getContainer())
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
      essentials={compact ? { statusBar: false } : undefined}
      controls={
        <MapControls
          position="top-right"
          showZoom={!compact}
          showCompass={!compact}
          draggableCompass
          showFullscreen={!compact}
        >
          {compact ? (
            <PanelPortalProvider value={fullscreen ? container : null}>
              <PaneTools label={label} />
            </PanelPortalProvider>
          ) : (
            <LidarLayersControl />
          )}
          {saveImage && <SaveMapImage overlays={imageOverlays} />}
        </MapControls>
      }
      containerProps={{ 'aria-label': label }}
      onMapCreate={create}
      onCreateError={onCreateError}
    >
      {/*
        Keep the scale at the bottom edge. Very short comparison panes only
        have room for the title, tools and attribution.
      */}
      <MapFloatingPanel
        position="bottom-left"
        data-pane-scale={pane}
        reserveLegendSpace={false}
        className={
          compact
            ? 'pointer-events-none left-2 flex flex-col items-start'
            : 'pointer-events-none left-2 flex max-w-[calc(100%-1rem)] flex-col items-start gap-2 md:max-w-[calc(100%-17rem)]'
        }
      >
        {(!compact || height >= 120) && (
          <MapScaleBar
            maxWidth={compact ? Math.max(35, Math.min(78, Math.floor(width * 0.25))) : undefined}
            hideAbovePitch={MAX_PITCH}
            className="static"
          />
        )}
        {status}
      </MapFloatingPanel>
      {/* Under the relief and the LiDAR layers: the anchor is put back on every style load. */}
      <SatelliteImagery visible={basemap === 'satellite'} beforeId={IMAGERY_ANCHOR} />
      <LidarTerrain />
      {pane === 'secondary' ? <LidarGalleryLayers /> : <LidarLayersPane overlays={overlays} groups={layerGroups} />}
      <CarriedWithMap give={() => ({ names: { [LABEL_ANCHOR]: '' } })} />
      {children}
    </ToolkitMap>
  )
}
